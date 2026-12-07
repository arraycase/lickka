import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "../config.js";
import { enqueue, getJob, listJobs, retryJob } from "../jobs.js";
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
import { and, eq, inArray } from "drizzle-orm";
import { createMcpServer, type McpDeps } from "./mcp.js";

export interface AppDeps extends McpDeps {}

const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|heic|heif|bmp|tiff?)$/i;

export function createApp(deps: AppDeps = {}) {
  const app = new Hono();

  app.use("*", cors({ origin: "*", allowHeaders: ["*"], exposeHeaders: ["mcp-session-id"] }));

  // Absolute URLs (images in MCP results) follow the host the request came in on.
  app.use("*", async (c, next) => {
    if (!process.env.PUBLIC_URL) config.server.publicUrl = new URL(c.req.url).origin;
    await next();
  });

  const guarded = async (c: any, next: () => Promise<void>) => {
    if (!config.server.apiToken) return next();
    const header = c.req.header("authorization") ?? "";
    const token = header.replace(/^Bearer\s+/i, "") || c.req.query("token");
    if (token !== config.server.apiToken) return c.json({ error: "unauthorized" }, 401);
    return next();
  };
  app.use("/api/*", guarded);
  app.use("/mcp", guarded);

  /* ------------------------------------------------------------ meta */
  app.get("/api/health", (c) => c.json({ ok: true, auth: Boolean(config.server.apiToken) }));
  app.get("/api/stats", async (c) => c.json(await stats()));
  app.get("/api/taxonomy", (c) =>
    c.json({
      platforms: taxonomy.PLATFORMS,
      fidelities: taxonomy.FIDELITIES,
      kinds: taxonomy.ITEM_KINDS,
      screenTypes: taxonomy.SCREEN_TYPES,
      sectionTypes: taxonomy.SECTION_TYPES,
      componentTypes: taxonomy.COMPONENT_TYPES,
      styleTags: taxonomy.STYLE_TAGS,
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
        sourceId: q.source,
        collectionId: q.collection,
        parentId: q.parent,
        status: q.status,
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

  /* -------------------------------------------------------- captures */
  app.post("/api/captures", async (c) => {
    const body = (await c.req.json()) as {
      urls: string[] | string;
      kind: "website" | "image";
      viewports?: Array<"desktop" | "tablet" | "mobile">;
      colorScheme?: "light" | "dark" | "both";
      allImages?: boolean;
      fidelity?: string;
      platform?: string;
    };
    const urls = (Array.isArray(body.urls) ? body.urls : String(body.urls).split(/\s+/))
      .map((u) => u.trim())
      .filter((u) => u && !u.startsWith("#"));
    if (!urls.length) return c.json({ error: "No URLs" }, 400);
    const jobIds: string[] = [];
    for (const url of urls.slice(0, 200)) {
      jobIds.push(
        body.kind === "website"
          ? await enqueue("capture_website", { url, viewports: body.viewports, colorScheme: body.colorScheme })
          : await enqueue("import_image", { url, allImages: body.allImages, fidelity: body.fidelity, platform: body.platform }),
      );
    }
    return c.json({ jobIds });
  });

  /* --------------------------------------------------------- uploads */
  app.post("/api/uploads", async (c) => {
    const form = await c.req.formData();
    const files = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
    if (!files.length) return c.json({ error: "No files" }, 400);
    const fidelity = String(form.get("fidelity") ?? "inspiration");
    const platform = String(form.get("platform") ?? "unknown");
    const name = String(form.get("name") || `Upload ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
    const db = await getDb();
    const sourceId = newId("src");
    await db.insert(sources).values({ id: sourceId, kind: "upload", name, platform, fidelity });
    const storage = getStorage();
    const jobIds: string[] = [];
    for (const f of files) {
      if (f.size > MAX_UPLOAD_BYTES || !(f.type.startsWith("image/") || IMAGE_EXT.test(f.name))) continue;
      const ext = (f.name.match(IMAGE_EXT)?.[1] ?? "png").toLowerCase();
      const key = `uploads/${newId("itm")}.${ext}`;
      await storage.put(key, Buffer.from(await f.arrayBuffer()), f.type || contentTypeFor(key));
      jobIds.push(await enqueue("process_upload", { key, filename: f.name, sourceId, fidelity, platform }));
    }
    return c.json({ sourceId, jobIds });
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
  app.get("/api/collections", async (c) => c.json(await listCollections()));
  app.post("/api/collections", async (c) => {
    const { name, description } = await c.req.json();
    if (!name) return c.json({ error: "name required" }, 400);
    return c.json(await createCollection(name, description));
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
    return new Response(new Uint8Array(file.body), {
      headers: { "content-type": file.contentType, "cache-control": "public, max-age=31536000, immutable" },
    });
  });

  /* ------------------------------------------------------------- MCP */
  app.all("/mcp", async (c) => {
    // Stateless: a fresh server + transport per request (works on serverless too).
    const server = createMcpServer(deps);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  });

  return app;
}
