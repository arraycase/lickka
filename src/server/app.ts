import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "../config.js";
import { enqueue, getJob, listJobs, retryJob } from "../jobs.js";
import { correctDesign, type Correction } from "../design-labels.js";
import { newId } from "../lib/ids.js";
import {
  addToCollection,
  createCollection,
  deleteCollection,
  deleteItem,
  deleteSource,
  getItem,
  getSource,
  listCollections,
  listSources,
  removeFromCollection,
  searchItems,
  similarItems,
  stats,
  updateItem,
} from "../queries.js";
import { contentTypeFor, getStorage } from "../storage/index.js";
import * as taxonomy from "../taxonomy.js";
import { getDb } from "../db/client.js";
import { items, sources } from "../db/schema.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createMcpServer, type McpDeps } from "./mcp.js";
import { authInfo, authorize, type AuthResult } from "./auth.js";
import { createToken, dbTokenStore, type TokenStore } from "./tokens.js";
import type { JWTVerifyGetKey } from "jose";
import {
  addCollectionToProject,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  projectsByCollection,
  removeCollectionFromProject,
  resolveProject,
  updateProject,
} from "../projects.js";
import {
  createFlow,
  deleteFlow,
  facets,
  getApp,
  getFlow,
  listApps,
  listFlows,
  setAppIcon,
  suggest,
  updateApp,
  updateFlow,
} from "../library.js";
import { queueCaptures, type CaptureRequest } from "../captures.js";

export interface AppDeps extends McpDeps {
  /** Signing keys for Google sign-in tokens (tests pass local keys; default: Google's). */
  authKeys?: JWTVerifyGetKey;
  /** Where personal access tokens are kept (tests use memory). */
  tokens?: TokenStore;
}

const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
const MAX_VIDEO_BYTES = 400 * 1024 * 1024;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|heic|heif|bmp|tiff?)$/i;
const VIDEO_EXT = /\.(mp4|mov|webm|m4v)$/i;
/** Large files arrive in parts: Netlify functions take request bodies up to 6 MB. */
const PART_BYTES = 4 * 1024 * 1024;
const MAX_PARTS = Math.ceil(MAX_VIDEO_BYTES / PART_BYTES);
const UPLOAD_ID = /^up_[a-z0-9]{8,40}$/;
/** What an uploaded video or animated GIF shows. */
const VIDEO_TYPES = new Set(["ui-interaction", "upload"]);
type ChunkedFile = { upload: string; name: string; type?: string; size: number; parts: number };

export function createApp(deps: AppDeps = {}) {
  const app = new Hono<{ Variables: { auth: AuthResult } }>();
  const tokens = deps.tokens ?? dbTokenStore;

  app.use("*", cors({ origin: "*", allowHeaders: ["*"], exposeHeaders: ["mcp-session-id"] }));

  // Absolute URLs (images in MCP results) follow the host the request came in on.
  app.use("*", async (c, next) => {
    if (!process.env.PUBLIC_URL) config.server.publicUrl = new URL(c.req.url).origin;
    await next();
  });

  // Public: the web app needs these before anyone has signed in.
  const PUBLIC_PATHS = new Set(["/api/health", "/api/auth"]);
  const guarded = async (c: any, next: () => Promise<void>) => {
    if (PUBLIC_PATHS.has(c.req.path)) return next();
    const header = c.req.header("authorization") ?? "";
    const token = header.replace(/^Bearer\s+/i, "") || c.req.query("token") || "";
    const result = await authorize(token, deps.authKeys, tokens);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    c.set("auth", result);
    return next();
  };
  app.use("/api/*", guarded);
  app.use("/mcp", guarded);
  app.use("/mcp/*", guarded);

  /** Project filter param (id, slug or name); an unknown project matches nothing. */
  const projectIdOf = async (ref?: string) => (ref ? ((await resolveProject(ref))?.id ?? "prj_none") : undefined);

  /* ------------------------------------------------------------ meta */
  app.get("/api/health", (c) => c.json({ ok: true, auth: authInfo().mode !== "none" }));
  app.get("/api/auth", (c) => c.json(authInfo()));
  app.get("/api/stats", async (c) => c.json(await stats()));

  /* -------------------------------------------------------- personal access tokens */
  // Only someone signed in with Google manages tokens, and only their own. A token can't make
  // more tokens, so a leaked one can be revoked without it having spawned others.
  const tokenOwner = (c: { get: (k: "auth") => AuthResult }) => {
    const a = c.get("auth");
    return a?.ok && a.via === "google" && a.user ? a.user.email : null;
  };
  const needsGoogle = { error: "Sign in with Google in the app to manage access tokens" };
  app.get("/api/tokens", async (c) => {
    const email = tokenOwner(c);
    if (!email) return c.json(needsGoogle, 403);
    return c.json({ email, tokens: await tokens.list(email) });
  });
  app.post("/api/tokens", async (c) => {
    const email = tokenOwner(c);
    if (!email) return c.json(needsGoogle, 403);
    const body = (await c.req.json().catch(() => ({}))) as { name?: string };
    try {
      return c.json(await createToken(tokens, email, String(body.name ?? "")), 201);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
  app.delete("/api/tokens/:id", async (c) => {
    const email = tokenOwner(c);
    if (!email) return c.json(needsGoogle, 403);
    return (await tokens.revoke(c.req.param("id"), email)) ? c.json({ ok: true }) : c.json({ error: "Token not found" }, 404);
  });
  app.get("/api/taxonomy", (c) =>
    c.json({
      platforms: taxonomy.PLATFORMS,
      fidelities: taxonomy.FIDELITIES,
      kinds: taxonomy.ITEM_KINDS,
      categories: taxonomy.APP_CATEGORIES,
      screenPatterns: taxonomy.SCREEN_PATTERN_GROUPS,
      uiElements: taxonomy.UI_ELEMENT_GROUPS,
      flowTypes: taxonomy.FLOW_GROUPS,
      sectionTypes: taxonomy.SECTION_TYPES,
      componentTypes: taxonomy.COMPONENT_TYPES,
      styleTags: taxonomy.STYLE_TAGS,
      designTypes: taxonomy.DESIGN_TYPE_DEFS.map((d) => ({ slug: d.slug, label: d.label })),
      visualStyles: taxonomy.VISUAL_STYLE_DEFS.map((d) => d.slug),
    }),
  );

  /* ----------------------------------------------------------- items */
  app.get("/api/items", async (c) => {
    const q = c.req.query();
    const embedding = q.q && deps.embedText && q.semantic !== "false" ? await deps.embedText(q.q) : null;
    return c.json(
      await searchItems({
        q: q.q,
        kind: q.kind,
        platform: q.platform,
        fidelity: q.fidelity,
        type: q.type,
        style: q.style,
        designType: q.design,
        needsReview: q.review === "1" || q.review === "true",
        hasVideo: q.video === "1" || q.video === "true",
        sourceId: q.source,
        collectionId: q.collection,
        parentId: q.parent,
        status: q.status,
        pattern: q.pattern,
        element: q.element,
        tag: q.tag,
        category: q.category,
        captureId: q.capture,
        version: q.version,
        projectId: await projectIdOf(q.project),
        includeDuplicates: q.includeDuplicates ? q.includeDuplicates === "1" || q.includeDuplicates === "true" : undefined,
        sort: q.sort as "latest" | "oldest" | "quality" | "position" | undefined,
        embedding,
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });
  app.get("/api/items/:id", async (c) => {
    const r = await getItem(c.req.param("id"));
    return r ? c.json(r) : c.json({ error: "not found" }, 404);
  });
  app.get("/api/items/:id/similar", async (c) =>
    c.json(await similarItems(c.req.param("id"), { limit: Number(c.req.query("limit") ?? 24), sameKind: c.req.query("all") !== "true" })),
  );
  app.patch("/api/items/:id", async (c) => {
    const body = await c.req.json();
    const patch: Record<string, unknown> = {};
    for (const k of ["title", "description", "tags", "type", "fidelity", "platform"]) if (k in body) patch[k] = body[k];
    await updateItem(c.req.param("id"), patch);
    return c.json({ ok: true });
  });
  /** A person's design type / style label. It is kept and teaches the classifier. */
  app.put("/api/items/:id/design", async (c) => {
    const body = (await c.req.json()) as Correction;
    try {
      return c.json(await correctDesign(c.req.param("id"), body));
    } catch (e) {
      const msg = (e as Error).message;
      return c.json({ error: msg }, msg === "not found" ? 404 : 400);
    }
  });
  /** Re-run the classifier over the library (labels people set are kept). */
  app.post("/api/classify", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const jobId = await enqueue("classify", body.itemId ? { near: body.itemId } : { all: true });
    return c.json({ jobId });
  });
  app.delete("/api/items/:id", async (c) => {
    await deleteItem(c.req.param("id"));
    return c.json({ ok: true });
  });
  app.post("/api/items/:id/retag", async (c) => {
    const db = await getDb();
    const id = c.req.param("id");
    await db.update(items).set({ status: "pending" }).where(eq(items.id, id));
    return c.json({ jobId: await enqueue("enrich", { itemId: id }) });
  });
  /** Re-runs enrichment for every screen that was never tagged (e.g. after adding an API key). */
  // (Re)record a captured web page: scroll-through video plus a clip per section.
  app.post("/api/items/:id/record", async (c) => {
    const id = c.req.param("id");
    const db = await getDb();
    const [it] = await db.select().from(items).where(eq(items.id, id));
    if (!it || it.kind !== "screen" || it.platform !== "web" || !it.pageUrl) return c.json({ error: "Only captured web pages can be recorded" }, 400);
    const viewport = it.tags.includes("desktop") ? "desktop" : it.tags.includes("tablet") ? "tablet" : "mobile";
    const colorScheme = it.tags.includes("dark") ? "dark" : "light";
    return c.json({ jobId: await enqueue("record_website", { url: it.pageUrl, colorScheme, screens: [{ screenId: id, viewport }] }) });
  });
  app.post("/api/retag-untagged", async (c) => {
    const db = await getDb();
    const screens = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.kind, "screen"), inArray(items.status, ["skipped", "failed"])));
    for (const s of screens) await enqueue("enrich", { itemId: s.id });
    return c.json({ queued: screens.length });
  });

  /* --------------------------------------------------------- sources */
  app.get("/api/sources", async (c) => c.json(await listSources()));
  app.get("/api/sources/:id", async (c) => {
    const r = await getSource(c.req.param("id"));
    return r ? c.json(r) : c.json({ error: "not found" }, 404);
  });
  app.delete("/api/sources/:id", async (c) => {
    await deleteSource(c.req.param("id"));
    return c.json({ ok: true });
  });

  /* ------------------------------------------------- apps & sites */
  app.get("/api/apps", async (c) => {
    const q = c.req.query();
    return c.json(
      await listApps({
        platform: q.platform,
        category: q.category,
        q: q.q,
        sort: q.sort as "latest" | "name" | "screens" | undefined,
        projectId: await projectIdOf(q.project),
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });
  app.get("/api/apps/:id", async (c) => {
    const r = await getApp(c.req.param("id"));
    return r ? c.json(r) : c.json({ error: "not found" }, 404);
  });
  app.patch("/api/apps/:id", async (c) => {
    const body = await c.req.json();
    const patch: Record<string, unknown> = {};
    for (const k of ["name", "category", "tagline", "platform", "url", "fidelity"]) if (k in body) patch[k] = body[k];
    await updateApp(c.req.param("id"), patch);
    return c.json({ ok: true });
  });
  app.delete("/api/apps/:id", async (c) => {
    await deleteSource(c.req.param("id"));
    return c.json({ ok: true });
  });
  app.post("/api/apps/:id/icon", async (c) => {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") return c.json({ error: "file required" }, 400);
    const sharpPkg = "sharp"; // runtime-only: keeps the native module out of serverless bundles
    const sharp = ((await import(sharpPkg)) as typeof import("sharp")).default;
    const png = await sharp(Buffer.from(await file.arrayBuffer()), { density: 300 })
      .resize(256, 256, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    return c.json({ iconUrl: await setAppIcon(c.req.param("id"), png) });
  });

  /* ----------------------------------------------------------- flows */
  app.get("/api/flows", async (c) => {
    const q = c.req.query();
    return c.json(
      await listFlows({
        platform: q.platform,
        sourceId: q.source,
        type: q.type,
        category: q.category,
        q: q.q,
        tag: q.tag,
        itemId: q.item,
        projectId: await projectIdOf(q.project),
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });
  app.get("/api/flows/:id", async (c) => {
    const r = await getFlow(c.req.param("id"));
    return r ? c.json(r) : c.json({ error: "not found" }, 404);
  });
  app.post("/api/flows", async (c) => {
    const body = await c.req.json();
    if (!body.name) return c.json({ error: "name required" }, 400);
    try {
      return c.json({ id: await createFlow(body) });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
  app.patch("/api/flows/:id", async (c) => {
    await updateFlow(c.req.param("id"), await c.req.json());
    return c.json({ ok: true });
  });
  app.delete("/api/flows/:id", async (c) => {
    await deleteFlow(c.req.param("id"));
    return c.json({ ok: true });
  });

  /* ------------------------------------------------- facets & search */
  app.get("/api/facets", async (c) =>
    c.json(
      await facets({
        platform: c.req.query("platform"),
        sourceId: c.req.query("source"),
        projectId: await projectIdOf(c.req.query("project")),
        tag: c.req.query("tag"),
      }),
    ),
  );
  app.get("/api/suggest", async (c) => c.json(await suggest(c.req.query("q") ?? "", c.req.query("platform"))));

  /* -------------------------------------------------------- captures */
  app.post("/api/captures", async (c) => {
    try {
      return c.json(await queueCaptures((await c.req.json()) as CaptureRequest));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });

  /* --------------------------------------------------------- uploads */
  // One part of a large file (see uploadFiles in the web app and the extension). The parts are
  // joined by the worker once /api/uploads names the file.
  app.put("/api/uploads/parts/:upload/:index", async (c) => {
    const upload = c.req.param("upload");
    const index = Number(c.req.param("index"));
    if (!UPLOAD_ID.test(upload) || !Number.isInteger(index) || index < 0 || index >= MAX_PARTS) return c.json({ error: "bad part" }, 400);
    const body = Buffer.from(await c.req.arrayBuffer());
    if (!body.length || body.length > PART_BYTES) return c.json({ error: `Parts must be 1 byte to ${PART_BYTES} bytes` }, 413);
    await getStorage().put(`uploads/parts/${upload}/${index}`, body, "application/octet-stream");
    return c.json({ ok: true });
  });

  app.post("/api/uploads", async (c) => {
    const form = await c.req.formData();
    const files = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
    let chunked: ChunkedFile[] = [];
    try {
      const raw = form.get("chunked");
      chunked = raw ? (JSON.parse(String(raw)) as ChunkedFile[]) : [];
      if (!Array.isArray(chunked)) chunked = [];
    } catch {
      return c.json({ error: "chunked must be JSON" }, 400);
    }
    chunked = chunked.filter(
      (f) => f && UPLOAD_ID.test(f.upload) && typeof f.name === "string" && Number.isInteger(f.parts) && f.parts > 0 && f.parts <= MAX_PARTS,
    );
    if (!files.length && !chunked.length) return c.json({ error: "No files" }, 400);
    const rawVideoType = String(form.get("videoType") ?? "");
    // Most videos and GIFs people save are UI animations; "upload" files them as other clips.
    const videoType = VIDEO_TYPES.has(rawVideoType) ? rawVideoType : "ui-interaction";
    const fidelity = String(form.get("fidelity") ?? "inspiration");
    const platform = String(form.get("platform") ?? "unknown");
    const name = String(form.get("name") || `Upload ${new Date().toISOString().slice(0, 16).replace("T", " ")}`).trim();
    const category = form.get("category") ? String(form.get("category")) : null;
    const db = await getDb();
    // Same app name + platform → same app (a new "version" of it), like Mobbin.
    let sourceId = form.get("appId") ? String(form.get("appId")) : "";
    if (!sourceId) {
      const [existing] = await db
        .select({ id: sources.id })
        .from(sources)
        .where(and(sql`lower(${sources.name}) = ${name.toLowerCase()}`, eq(sources.platform, platform)));
      sourceId = existing?.id ?? "";
    }
    if (!sourceId) {
      sourceId = newId("src");
      await db.insert(sources).values({ id: sourceId, kind: "upload", name, platform, fidelity, category });
    } else if (category) {
      await db.update(sources).set({ category }).where(eq(sources.id, sourceId));
    }
    const flowName = form.get("flowName") ? String(form.get("flowName")).trim() : "";
    const flowId = flowName
      ? await createFlow({ sourceId, name: flowName, type: form.get("flowType") ? String(form.get("flowType")) : null, platform })
      : undefined;
    // Saved from the browser extension: remember the page it came from.
    const rawPage = form.get("pageUrl") ? String(form.get("pageUrl")) : "";
    const pageUrl = /^https?:\/\//i.test(rawPage) ? rawPage.slice(0, 2000) : undefined;
    const title = form.get("title") ? String(form.get("title")).trim().slice(0, 200) || undefined : undefined;
    const storage = getStorage();
    const jobIds: string[] = [];
    for (const [position, f] of files.entries()) {
      const isVideo = f.type.startsWith("video/") || VIDEO_EXT.test(f.name);
      if (!isVideo && !(f.type.startsWith("image/") || IMAGE_EXT.test(f.name))) continue;
      if (f.size > (isVideo ? MAX_VIDEO_BYTES : MAX_UPLOAD_BYTES)) continue;
      const ext = (f.name.match(isVideo ? VIDEO_EXT : IMAGE_EXT)?.[1] ?? (isVideo ? "mp4" : "png")).toLowerCase();
      const key = `uploads/${newId("itm")}.${ext}`;
      await storage.put(key, Buffer.from(await f.arrayBuffer()), f.type || contentTypeFor(key));
      jobIds.push(await enqueue("process_upload", { key, filename: f.name, sourceId, fidelity, platform, flowId, position, pageUrl, title, videoType }));
    }
    for (const [i, f] of chunked.entries()) {
      const isVideo = (f.type ?? "").startsWith("video/") || VIDEO_EXT.test(f.name);
      if (!isVideo && !((f.type ?? "").startsWith("image/") || IMAGE_EXT.test(f.name))) continue;
      if (f.size > (isVideo ? MAX_VIDEO_BYTES : MAX_UPLOAD_BYTES)) continue;
      const ext = (f.name.match(isVideo ? VIDEO_EXT : IMAGE_EXT)?.[1] ?? (isVideo ? "mp4" : "png")).toLowerCase();
      const key = `uploads/${newId("itm")}.${ext}`;
      jobIds.push(
        await enqueue("process_upload", {
          key,
          filename: f.name,
          sourceId,
          fidelity,
          platform,
          flowId,
          position: files.length + i,
          pageUrl,
          title,
          videoType,
          upload: f.upload,
          parts: f.parts,
        }),
      );
    }
    return c.json({ sourceId, flowId, jobIds });
  });

  /* ------------------------------------------------------------ jobs */
  app.get("/api/jobs", async (c) => {
    const status = c.req.query("status");
    return c.json(await listJobs({ limit: Number(c.req.query("limit") ?? 50), status: status ? status.split(",") : undefined }));
  });
  app.get("/api/jobs/:id", async (c) => {
    const j = await getJob(c.req.param("id"));
    return j ? c.json(j) : c.json({ error: "not found" }, 404);
  });
  app.post("/api/jobs/:id/retry", async (c) => {
    await retryJob(c.req.param("id"));
    return c.json({ ok: true });
  });

  /* ----------------------------------------------------- collections */
  app.get("/api/collections", async (c) => {
    const [cols, byCol] = await Promise.all([listCollections(), projectsByCollection()]);
    return c.json(cols.map((col) => ({ ...col, projects: byCol[col.id] ?? [] })));
  });
  app.post("/api/collections", async (c) => {
    const { name, description, projectId } = await c.req.json();
    if (!name) return c.json({ error: "name required" }, 400);
    const col = await createCollection(name, description);
    if (projectId) await addCollectionToProject(projectId, col.id);
    return c.json(col);
  });

  /* -------------------------------------------------------- projects */
  app.get("/api/projects", async (c) => c.json(await listProjects()));
  app.get("/api/projects/:ref", async (c) => {
    const p = await getProject(c.req.param("ref"));
    return p ? c.json(p) : c.json({ error: "not found" }, 404);
  });
  app.post("/api/projects", async (c) => {
    const body = await c.req.json();
    if (!body.name?.trim()) return c.json({ error: "name required" }, 400);
    return c.json(await createProject(body));
  });
  app.patch("/api/projects/:id", async (c) => {
    await updateProject(c.req.param("id"), await c.req.json());
    return c.json(await getProject(c.req.param("id")));
  });
  app.delete("/api/projects/:id", async (c) => {
    await deleteProject(c.req.param("id"));
    return c.json({ ok: true });
  });
  app.post("/api/projects/:id/collections", async (c) => {
    const { collectionId } = await c.req.json();
    await addCollectionToProject(c.req.param("id"), collectionId);
    return c.json({ ok: true });
  });
  app.delete("/api/projects/:id/collections/:collectionId", async (c) => {
    await removeCollectionFromProject(c.req.param("id"), c.req.param("collectionId"));
    return c.json({ ok: true });
  });
  app.delete("/api/collections/:id", async (c) => {
    await deleteCollection(c.req.param("id"));
    return c.json({ ok: true });
  });
  app.post("/api/collections/:id/items", async (c) => {
    const { itemId, note } = await c.req.json();
    await addToCollection(c.req.param("id"), itemId, note);
    return c.json({ ok: true });
  });
  app.delete("/api/collections/:id/items/:itemId", async (c) => {
    await removeFromCollection(c.req.param("id"), c.req.param("itemId"));
    return c.json({ ok: true });
  });

  /* ----------------------------------------------------------- files */
  app.get("/files/*", async (c) => {
    const key = decodeURIComponent(c.req.path.replace(/^\/files\//, ""));
    if (key.includes("..")) return c.text("bad key", 400);
    const file = await getStorage().get(key);
    if (!file) return c.text("not found", 404);
    const headers: Record<string, string> = {
      "content-type": file.contentType,
      "cache-control": "public, max-age=31536000, immutable",
      "accept-ranges": "bytes",
    };
    // Videos are read in byte ranges (Safari will not play an MP4 without them).
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
    const size = file.body.length;
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      return new Response(new Uint8Array(file.body.subarray(start, end + 1)), {
        status: 206,
        headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
      });
    }
    return new Response(new Uint8Array(file.body), { headers: { ...headers, "content-length": String(size) } });
  });

  /* ------------------------------------------------------------- MCP */
  // /mcp sees the whole library; /mcp/<project-slug> (or /mcp?project=...) only that project.
  const mcpHandler = async (c: any) => {
    const ref = c.req.param("project") ?? c.req.query("project");
    const project = ref ? await resolveProject(ref) : null;
    if (ref && !project) return c.json({ error: `unknown project: ${ref}` }, 404);
    // Stateless: a fresh server + transport per request (works on serverless too).
    const server = createMcpServer(deps, { project });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  };
  app.all("/mcp", mcpHandler);
  app.all("/mcp/:project", mcpHandler);

  return app;
}
