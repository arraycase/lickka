import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { enqueue, getJob, listJobs } from "../jobs.js";
import { agentImageKey } from "../lib/keys.js";
import { queueCaptures } from "../captures.js";
import { facets, getApp, getFlow, listApps, listFlows } from "../library.js";
import {
  addToCollection,
  createCollection,
  getItem,
  listCollections,
  searchItems,
  similarItems,
  stats,
  type ItemDto,
} from "../queries.js";
import { getStorage } from "../storage/index.js";
import type { Project } from "../db/schema.js";
import { addCollectionToProject, getProject, listProjects, resolveProject } from "../projects.js";
import {
  APP_CATEGORIES,
  FIDELITIES,
  FLOW_TYPES,
  ITEM_KINDS,
  PLATFORMS,
  SCREEN_PATTERNS,
  STYLE_TAGS,
  DESIGN_TYPES,
  INTERACTION_SLUGS,
  INTERACTION_TYPES,
  UI_ELEMENTS,
  labelOf,
} from "../taxonomy.js";
import { upsertSource } from "../lib/sources.js";
import { newId } from "../lib/ids.js";

const INTERACTION_LABEL = new Map<string, string>(INTERACTION_TYPES.map((t) => [t.slug, t.label]));
/** Agents send files inline (base64); Netlify functions take request bodies up to 6 MB. */
const MAX_INLINE_BYTES = 3 * 1024 * 1024; // ~4 MB once base64-encoded
const MEDIA_EXT = /\.(png|jpe?g|webp|gif|avif|mp4|mov|webm|m4v)$/i;

export interface McpDeps {
  embedText?: (q: string) => Promise<number[] | null>;
}

const json = (data: unknown) => ({ type: "text" as const, text: JSON.stringify(data, null, 2) });

/** Compact representation used in lists (keeps agent context small). */
function brief(i: ItemDto & { similarity?: number }) {
  return {
    id: i.id,
    kind: i.kind,
    type: i.type,
    title: i.title,
    description: i.description ? i.description.slice(0, 240) : null,
    platform: i.platform,
    fidelity: i.fidelity,
    app: i.sourceName,
    app_id: i.sourceId,
    ...(i.kind === "screen" ? { patterns: i.patterns, elements: i.elements.slice(0, 12) } : {}),
    ...(i.kind === "section" && (i.tokens as { section?: Record<string, unknown> }).section
      ? (({ layout, columns, background, theme, align }) => ({ layout, columns, background, theme, align }))(
          (i.tokens as { section: Record<string, unknown> }).section,
        )
      : {}),
    ...(i.kind === "video" && i.type
      ? {
          interaction_kind: i.type,
          interaction_label: INTERACTION_LABEL.get(i.type) ?? labelOf(i.type),
          ...((i.tokens as { interaction?: { label?: string; did?: string[] } }).interaction
            ? (({ label, did }) => ({ interaction_target: label ?? null, interaction_steps: (did ?? []).slice(0, 8) }))(
                (i.tokens as { interaction: { label?: string; did?: string[] } }).interaction,
              )
            : {}),
        }
      : {}),
    ...(i.videoUrl
      ? {
          video_url: i.videoUrl,
          video_seconds: i.duration ? Math.round(i.duration * 10) / 10 : null,
          ...(i.kind === "section" ? { interaction: ((i.tokens as { interaction?: { did?: string[] } }).interaction?.did ?? []).slice(0, 8) } : {}),
        }
      : {}),
    ...((i.kind === "screen" || i.kind === "video") && i.designType
      ? { design_type: i.designType, design_type_confidence: i.classification?.scores[0]?.score ?? null, labelled_by: i.classification?.from }
      : {}),
    colors: i.colors.slice(0, 5).map((c) => c.hex),
    style: i.styleTags,
    size_px: i.width && i.height ? `${i.width}x${i.height}` : null,
    thumb_url: i.thumbUrl,
    page_url: i.pageUrl,
    ...(i.similarity !== undefined ? { similarity: i.similarity } : {}),
  };
}

async function imageBlock(itemId: string) {
  const file = await getStorage().get(agentImageKey(itemId));
  if (!file) return null;
  return { type: "image" as const, data: file.body.toString("base64"), mimeType: "image/webp" };
}

export interface McpOptions {
  /** Scope every tool to this project (the /mcp/<slug> endpoint). */
  project?: Project | null;
}

const PROJECT_ARG = z
  .string()
  .optional()
  .describe("Limit to a project (id, slug or name): only its collections and apps. See list_projects.");

export function createMcpServer(deps: McpDeps = {}, opts: McpOptions = {}) {
  const scoped = opts.project ?? null;
  const base =
    "Private design reference library organised like Mobbin: apps/sites → screens (tagged with screen patterns and UI elements) → flows. " +
    "Screens, web page sections (navigation, hero, features, pricing, footer…) and UI components come from captured websites, app screenshots and inspiration sources. " +
    "Use search_designs (or list_apps / list_flows) to find references, then get_design for the image, measured spec (CSS styles / design tokens, in points) and HTML. " +
    "fidelity='real-device' and 'design-file' items have exact measurements; 'inspiration' items are mood/style references only. " +
    "Projects group collections for one product: pass `project` to tools, or read list_projects.";
  const instructions = scoped
    ? `You are connected to the project "${scoped.name}" (${scoped.slug}) of a private design library. Every tool only sees this project's collections and apps. ` +
      (scoped.brief ? `Project brief, follow it when choosing references:\n${scoped.brief}\n\n` : "") +
      (scoped.description ? `About the project: ${scoped.description}\n\n` : "") +
      base
    : base;
  const server = new McpServer({ name: scoped ? `design-library:${scoped.slug}` : "design-library", version: "0.2.0" }, { instructions });

  /** Project to scope a call to: an explicit argument wins over the endpoint's project. */
  const scopeOf = async (ref?: string): Promise<{ id?: string; error?: string }> => {
    if (!ref) return { id: scoped?.id };
    const p = await resolveProject(ref);
    return p ? { id: p.id } : { error: `Unknown project "${ref}". Call list_projects.` };
  };
  const fail = (msg: string) => ({ content: [json({ error: msg })], isError: true });

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description: "Projects group collections and apps for one product, with a brief. Pass a project's slug as `project` to other tools to search only its references.",
      inputSchema: {},
    },
    async () => {
      const all = scoped ? [(await getProject(scoped.id))!] : await listProjects();
      return {
        content: [
          json(
            all.map((p) => ({
              id: p.id,
              slug: p.slug,
              name: p.name,
              description: p.description,
              brief: p.brief,
              collections: p.collections.map((c) => `${c.name} (${c.count})`),
              apps: p.apps.map((a) => a.name),
              screens: p.screens,
              ui_elements: p.elements,
            })),
          ),
        ],
      };
    },
  );

  server.registerTool(
    "get_project",
    {
      title: "Get a project",
      description: "A project's brief, collections, apps and what kinds of references it holds (screen patterns, UI elements, styles). Read this first when working on that product.",
      inputSchema: { project: z.string().optional().describe("Project id, slug or name (defaults to the connected project)") },
    },
    async ({ project }) => {
      const ref = project ?? scoped?.id;
      if (!ref) return fail("Pass project (see list_projects).");
      const p = await getProject(ref);
      if (!p) return fail(`Unknown project "${ref}".`);
      const f = await facets({ projectId: p.id });
      const top = (m: Record<string, number>, n = 15) =>
        Object.entries(m)
          .sort((a, b) => b[1] - a[1])
          .slice(0, n)
          .map(([k, v]) => `${labelOf(k)} (${v})`);
      return {
        content: [
          json({
            id: p.id,
            slug: p.slug,
            name: p.name,
            description: p.description,
            brief: p.brief,
            collections: p.collections,
            apps: p.apps.map(({ iconUrl, ...a }) => a),
            totals: { screens: p.screens, ui_elements: p.elements },
            screen_patterns: top(f.pattern),
            ui_elements: top(f.ui),
            flow_types: top(f.flow),
            styles: top(f.style, 10),
            platforms: f.platform,
          }),
        ],
      };
    },
  );

  server.registerTool(
    "search_designs",
    {
      title: "Search design references",
      description:
        "Search screens, page sections and UI components by text (meaning + keywords) and Mobbin-style filters. Returns compact results; call get_design for details and the image.",
      inputSchema: {
        query: z.string().optional().describe("What you are looking for, e.g. 'dark pricing table with toggle'"),
        kind: z
          .enum(ITEM_KINDS)
          .optional()
          .describe("screen, section, component, or video (recorded website interactions, saved UI animations and uploaded clips)"),
        interaction: z
          .enum(["any", ...INTERACTION_SLUGS])
          .optional()
          .describe(
            `Videos of a UI interaction (implies kind=video). 'any' = every interaction kind. ${INTERACTION_TYPES.map((t) => `${t.slug}: ${t.label}`).join("; ")}`,
          ),
        has_video: z.boolean().optional().describe("Only items with a recording: videos, and page sections with a clip of them being used (hover, tabs, carousels)"),
        platform: z.enum(PLATFORMS).optional(),
        fidelity: z.enum(FIDELITIES).optional().describe("real-device / design-file = measurable; inspiration = mood only"),
        pattern: z
          .array(z.string())
          .optional()
          .describe(`Screen patterns (any of): ${SCREEN_PATTERNS.join(", ")}`),
        element: z
          .array(z.string())
          .optional()
          .describe(`kind=screen: screens containing any of these UI elements. kind=section|component: use 'type' instead. Values: ${UI_ELEMENTS.join(", ")}`),
        type: z
          .string()
          .optional()
          .describe("Primary type: a screen pattern for screens, a UI element / page section for components and sections"),
        category: z.enum(APP_CATEGORIES).optional().describe("App category"),
        style: z
          .array(z.enum(STYLE_TAGS))
          .optional()
          .describe("Visual styles (any of), e.g. ['glassmorphism'] or ['minimal','editorial']"),
        design_type: z
          .array(z.enum(DESIGN_TYPES))
          .optional()
          .describe("What the image is (any of): app-screen, website, dashboard, ui-kit, icon-set, illustration, 3d-render, branding, poster, photo, typography, wireframe"),
        source_id: z.string().optional(),
        collection_id: z.string().optional(),
        project: PROJECT_ARG,
        limit: z.number().int().optional().describe("Default 10, max 50"),
      },
    },
    async (a) => {
      const scope = await scopeOf(a.project);
      if (scope.error) return fail(scope.error);
      const embedding = a.query && deps.embedText ? await deps.embedText(a.query) : null;
      const interactionTypes = a.interaction === "any" ? INTERACTION_SLUGS.filter((t) => t !== "upload") : a.interaction ? [a.interaction] : undefined;
      const r = await searchItems({
        q: a.query,
        kind: interactionTypes ? "video" : a.kind,
        hasVideo: a.has_video,
        platform: a.platform,
        fidelity: a.fidelity,
        type: interactionTypes ?? a.type,
        pattern: a.pattern,
        element: a.element,
        category: a.category,
        style: a.style,
        designType: a.design_type,
        sourceId: a.source_id,
        collectionId: a.collection_id,
        projectId: scope.id,
        embedding,
        limit: Math.min(a.limit ?? 10, 50),
      });
      return { content: [json({ mode: r.mode, total: r.total, keywordMatches: r.textMatches, results: r.items.map(brief) })] };
    },
  );

  server.registerTool(
    "get_design",
    {
      title: "Get a design reference",
      description:
        "Full details for one screen/section/component: image, description, colours, measured spec (styles/tokens; px are CSS px = points), HTML snippet (web), and its sections/components.",
      inputSchema: {
        id: z.string(),
        include_image: z.boolean().optional().describe("Attach the image (default true)"),
        include_html: z.boolean().optional().describe("Include HTML snippet when available (default true)"),
      },
    },
    async ({ id, include_image, include_html }) => {
      const r = await getItem(id);
      if (!r) return { content: [json({ error: "not found" })], isError: true };
      const { item } = r;
      const html = include_html === false ? undefined : item.html?.slice(0, 12000);
      const data = {
        ...brief(item),
        description: item.description,
        tags: item.tags,
        patterns: item.patterns,
        elements: item.elements,
        quality: item.quality,
        status: item.status,
        points_per_pixel: item.scale ? Number((1 / item.scale).toFixed(4)) : 1,
        bbox_points: item.bbox,
        spec: item.tokens,
        html,
        image_url: item.imageUrl,
        preview_url: item.previewUrl,
        app: { id: r.source.id, name: r.source.name, url: r.source.url, kind: r.source.kind, category: r.source.category },
        flows: r.flows,
        capture: r.capture && {
          device: r.capture.device,
          viewport: [r.capture.viewportW, r.capture.viewportH],
          scale: r.capture.scale,
          color_scheme: r.capture.colorScheme,
        },
        parent: r.parent ? brief(r.parent) : null,
        ...(item.kind !== "screen" && r.appearsOn.length > 1
          ? { same_on_pages: r.appearsOn.map((a) => a.pageUrl), canonical_id: r.canonicalId }
          : {}),
        sections: r.sections.map(brief),
        components: r.components.map((c) => ({ ...brief(c), spec: c.tokens })),
      };
      const content: Array<ReturnType<typeof json> | { type: "image"; data: string; mimeType: string }> = [json(data)];
      if (include_image !== false) {
        const img = await imageBlock(id);
        if (img) content.push(img);
      }
      return { content };
    },
  );

  server.registerTool(
    "find_similar",
    {
      title: "Find visually similar designs",
      description: "Visual nearest neighbours of a design (CLIP image embeddings).",
      inputSchema: {
        id: z.string(),
        limit: z.number().int().optional(),
        same_kind: z.boolean().optional().describe("Only items of the same kind (default true)"),
      },
    },
    async ({ id, limit, same_kind }) => {
      const r = await similarItems(id, { limit: Math.min(limit ?? 8, 30), sameKind: same_kind });
      return { content: [json(r.map(brief))] };
    },
  );

  server.registerTool(
    "list_apps",
    {
      title: "List apps and sites",
      description: "Apps (ios/android) and sites (web) in the library, with category, tagline and counts.",
      inputSchema: {
        platform: z.enum(PLATFORMS).optional(),
        category: z.enum(APP_CATEGORIES).optional(),
        query: z.string().optional().describe("Name / domain / tagline contains"),
        project: PROJECT_ARG,
        limit: z.number().int().optional(),
      },
    },
    async (a) => {
      const scope = await scopeOf(a.project);
      if (scope.error) return fail(scope.error);
      const r = await listApps({ platform: a.platform, category: a.category, q: a.query, projectId: scope.id, limit: Math.min(a.limit ?? 50, 200) });
      return {
        content: [
          json({
            total: r.total,
            apps: r.apps.map((s) => ({
              id: s.id,
              name: s.name,
              platform: s.platform,
              category: s.category,
              tagline: s.tagline,
              url: s.url,
              fidelity: s.fidelity,
              screens: s.screens,
              ui_elements: s.elements,
              flows: s.flowCount,
              icon_url: s.iconUrl,
            })),
          }),
        ],
      };
    },
  );

  server.registerTool(
    "get_app",
    {
      title: "Get an app or site",
      description:
        "One app/site: versions (capture dates), screens, flows, its section library (navigation, hero, features, pricing, footer… each once, repeats across pages removed), and the design tokens measured on it (colours, fonts, sizes, radii, spacing, CSS variables).",
      inputSchema: { id: z.string(), version: z.string().optional().describe("YYYY-MM-DD; default all") },
    },
    async ({ id, version }) => {
      const r = await getApp(id);
      if (!r) return { content: [json({ error: "not found" })], isError: true };
      const screens = await searchItems({ sourceId: id, kind: "screen", version, limit: 100, sort: "position" });
      const fl = await listFlows({ sourceId: id, limit: 100 });
      const secs = await searchItems({ sourceId: id, kind: "section", limit: 200, sort: "position" });
      const sectionLibrary: Record<string, Array<{ id: string; title: string | null; page_url: string | null; device: string | undefined }>> = {};
      for (const s of secs.items)
        (sectionLibrary[s.type ?? "other"] ??= []).push({
          id: s.id,
          title: s.title,
          page_url: s.pageUrl,
          device: s.tags.find((t) => ["desktop", "tablet", "mobile-web"].includes(t)),
        });
      return {
        content: [
          json({
            app: { ...r.app, previews: undefined, meta: undefined },
            versions: r.versions,
            screens: screens.items.map(brief),
            flows: fl.flows.map((f) => ({ id: f.id, name: f.name, type: f.type, steps: f.steps })),
            sections: sectionLibrary,
            design_tokens: r.tokens,
          }),
        ],
      };
    },
  );

  server.registerTool(
    "list_flows",
    {
      title: "List flows",
      description: `Flows are ordered screen sequences (e.g. onboarding, checkout). Filter by type: ${FLOW_TYPES.join(", ")}.`,
      inputSchema: {
        query: z.string().optional(),
        type: z.string().optional(),
        platform: z.enum(PLATFORMS).optional(),
        app_id: z.string().optional(),
        project: PROJECT_ARG,
        limit: z.number().int().optional(),
      },
    },
    async (a) => {
      const scope = await scopeOf(a.project);
      if (scope.error) return fail(scope.error);
      const r = await listFlows({ q: a.query, type: a.type, platform: a.platform, sourceId: a.app_id, projectId: scope.id, limit: Math.min(a.limit ?? 20, 100) });
      return {
        content: [
          json({
            total: r.total,
            flows: r.flows.map((f) => ({
              id: f.id,
              name: f.name,
              type: f.type ? labelOf(f.type) : null,
              app: f.sourceName,
              app_id: f.sourceId,
              platform: f.platform,
              steps: f.steps,
            })),
          }),
        ],
      };
    },
  );

  server.registerTool(
    "get_flow",
    {
      title: "Get a flow",
      description: "A flow's screens in order (with the action taken on each step). Optionally attaches the step images.",
      inputSchema: {
        id: z.string(),
        include_images: z.boolean().optional().describe("Attach up to 8 step images (default true)"),
      },
    },
    async ({ id, include_images }) => {
      const r = await getFlow(id);
      if (!r) return { content: [json({ error: "not found" })], isError: true };
      const content: Array<ReturnType<typeof json> | { type: "image"; data: string; mimeType: string }> = [
        json({
          flow: r.flow,
          app: { id: r.source.id, name: r.source.name, platform: r.source.platform },
          steps: r.steps.map((s, i) => ({ step: i + 1, action: s.action, ...brief(s.item) })),
        }),
      ];
      if (include_images !== false)
        for (const s of r.steps.slice(0, 8)) {
          const img = await imageBlock(s.item.id);
          if (img) content.push(img);
        }
      return { content };
    },
  );

  server.registerTool(
    "capture",
    {
      title: "Capture new references",
      description:
        "Queue captures of URLs you were explicitly given. kind='website' captures full pages (desktop/tablet/mobile) with sections and tokens, plus UI elements only when ui_elements=true; give flow_name to save several URLs, in order, as a flow. kind='image' imports the main image or video from an image page or a direct image, GIF or video URL (Dribbble shot, Pinterest pin, Behance, any page); videos and animated GIFs are saved as videos, filed as UI interactions unless video_type='upload'. Returns job ids; poll with job_status.",
      inputSchema: {
        urls: z.array(z.string()).describe("URLs to capture"),
        kind: z.enum(["website", "image"]),
        viewports: z.array(z.enum(["desktop", "tablet", "mobile"])).optional(),
        color_scheme: z.enum(["light", "dark", "both"]).optional(),
        flow_name: z.string().optional().describe("kind=website: save the URLs as a flow, e.g. 'Signup'"),
        flow_type: z.string().optional().describe(`Flow type: ${FLOW_TYPES.join(", ")}`),
        all_images: z.boolean().optional().describe("kind=image: import every large image and video on the page"),
        video_type: z
          .enum(["ui-interaction", "upload"])
          .optional()
          .describe("kind=image: videos and animated GIFs are UI interactions (default) or other clips ('upload')"),
        fidelity: z.enum(FIDELITIES).optional().describe("kind=image: defaults to inspiration"),
        platform: z.enum(PLATFORMS).optional(),
        ui_elements: z
          .boolean()
          .optional()
          .describe("kind=website: also cut out UI elements (buttons, cards, inputs…). Off unless the user asks for them."),
      },
    },
    async (a) => {
      const r = await queueCaptures(
        {
          urls: a.urls,
          kind: a.kind,
          viewports: a.viewports,
          colorScheme: a.color_scheme,
          flowName: a.flow_name,
          flowType: a.flow_type,
          allImages: a.all_images,
          fidelity: a.fidelity,
          platform: a.platform,
          uiElements: a.ui_elements,
          videoType: a.video_type,
        },
        50,
      );
      return {
        content: [
          json({ queued: r.jobIds.length, job_ids: r.jobIds, flow_ids: r.flowIds, note: "Jobs run on the capture worker; check job_status." }),
        ],
      };
    },
  );

  server.registerTool(
    "job_status",
    {
      title: "Capture job status",
      description: "Status of capture/enrichment jobs (pass ids, or omit for the latest 20).",
      inputSchema: { job_ids: z.array(z.string()).optional() },
    },
    async ({ job_ids }) => {
      const jobs = job_ids?.length
        ? (await Promise.all(job_ids.map((id) => getJob(id)))).filter(Boolean)
        : await listJobs({ limit: 20 });
      return {
        content: [
          json(
            jobs.map((j) => ({
              id: j!.id,
              type: j!.type,
              status: j!.status,
              progress: j!.progress,
              error: j!.error,
              result: j!.result,
              payload: j!.payload,
            })),
          ),
        ],
      };
    },
  );

  server.registerTool(
    "list_collections",
    {
      title: "List collections",
      description: "Saved boards/collections of references (only the project's when scoped). Search inside one with search_designs collection_id.",
      inputSchema: { project: PROJECT_ARG },
    },
    async ({ project }) => {
      const scope = await scopeOf(project);
      if (scope.error) return fail(scope.error);
      let cols = await listCollections();
      if (scope.id) {
        const p = await getProject(scope.id);
        const ids = new Set(p?.collections.map((c) => c.id));
        cols = cols.filter((c) => ids.has(c.id));
      }
      return { content: [json(cols.map(({ coverUrl, coverUrls, ...c }) => c))] };
    },
  );

  server.registerTool(
    "save_to_collection",
    {
      title: "Save to collection",
      description: "Add a design to a collection (created if the name does not exist yet).",
      inputSchema: {
        id: z.string().describe("Design id"),
        collection: z.string().describe("Collection id or name"),
        note: z.string().optional(),
      },
    },
    async ({ id, collection, note }) => {
      const all = await listCollections();
      const found = all.find((c) => c.id === collection || c.name.toLowerCase() === collection.toLowerCase());
      const col = found ?? (await createCollection(collection));
      await addToCollection(col.id, id, note);
      // A collection created from a project's endpoint joins that project.
      if (!found && scoped) await addCollectionToProject(scoped.id, col.id);
      return { content: [json({ ok: true, collection_id: col.id, collection: col.name })] };
    },
  );

  server.registerTool(
    "library_overview",
    {
      title: "Library overview",
      description: "Counts and the filter values in use: screen patterns, UI elements, flow types, app categories, platforms, styles, design types.",
      inputSchema: { platform: z.enum(PLATFORMS).optional(), project: PROJECT_ARG },
    },
    async ({ platform, project }) => {
      const scope = await scopeOf(project);
      if (scope.error) return fail(scope.error);
      const f = await facets({ platform, projectId: scope.id });
      const labelled = (m: Record<string, number>) =>
        Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, { label: labelOf(k), count: v }]));
      return {
        content: [
          json({
            totals: (await stats()).byKind,
            screen_patterns: labelled(f.pattern),
            screen_elements: labelled(f.element),
            ui_element_items: labelled(f.ui),
            flow_types: labelled(f.flow),
            app_categories: f.category,
            platforms: f.platform,
            styles: f.style,
            design_types: f.design,
            interaction_videos: Object.fromEntries(
              Object.entries(f.interaction)
                .sort((a, b) => b[1] - a[1])
                .map(([k, v]) => [k, { label: INTERACTION_LABEL.get(k) ?? labelOf(k), count: v }]),
            ),
          }),
        ],
      };
    },
  );

  server.registerTool(
    "upload_media",
    {
      title: "Upload images, GIFs or videos",
      description:
        "Add files you were given to the library, sent inline as base64 (up to 3 MB each; for bigger files use the web app or the browser extension, or capture kind='image' with a URL). Images become screens and are tagged automatically; videos and animated GIFs become videos, filed as UI interactions unless video_type='upload'. Returns job ids; poll with job_status.",
      inputSchema: {
        files: z
          .array(z.object({ filename: z.string().describe("With extension: png, jpg, webp, gif, avif, mp4, mov, webm or m4v"), data_base64: z.string() }))
          .min(1)
          .max(10),
        title: z.string().optional(),
        page_url: z.string().optional().describe("Where the files come from, if anywhere"),
        name: z.string().optional().describe("App or site to file them under; defaults to the page's domain, or 'Uploaded by agents'"),
        video_type: z.enum(["ui-interaction", "upload"]).optional(),
        platform: z.enum(PLATFORMS).optional(),
      },
    },
    async (a) => {
      let domain = "";
      try {
        domain = a.page_url ? new URL(a.page_url).hostname.replace(/^www\./, "") : "";
      } catch {
        return fail("page_url is not a URL");
      }
      const files = a.files.map((f) => ({ ...f, body: Buffer.from(f.data_base64, "base64") }));
      for (const f of files) {
        if (!MEDIA_EXT.test(f.filename)) return fail(`${f.filename}: only png, jpg, webp, gif, avif, mp4, mov, webm and m4v files`);
        if (!f.body.length) return fail(`${f.filename}: empty or not base64`);
        if (f.body.length > MAX_INLINE_BYTES) return fail(`${f.filename}: over 3 MB; upload it in the web app or pass a URL to capture`);
      }
      const name = a.name?.trim() || domain || "Uploaded by agents";
      const sourceId = await upsertSource({ kind: "upload", name, domain: domain || name.toLowerCase(), platform: a.platform ?? "unknown", fidelity: "inspiration" });
      const storage = getStorage();
      const jobIds: string[] = [];
      for (const [position, f] of files.entries()) {
        const ext = f.filename.match(MEDIA_EXT)![1].toLowerCase();
        const key = `uploads/${newId("itm")}.${ext}`;
        await storage.put(key, f.body, contentTypeOf(ext));
        jobIds.push(
          await enqueue("process_upload", {
            key,
            filename: f.filename,
            sourceId,
            fidelity: "inspiration",
            platform: a.platform ?? "unknown",
            position,
            pageUrl: a.page_url && /^https?:\/\//i.test(a.page_url) ? a.page_url : undefined,
            title: a.title,
            videoType: a.video_type ?? "ui-interaction",
          }),
        );
      }
      return { content: [json({ queued: jobIds.length, job_ids: jobIds, app_id: sourceId, note: "Processing runs on the capture worker; check job_status." })] };
    },
  );

  return server;
}

function contentTypeOf(ext: string): string {
  const video: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
  return video[ext] ?? `image/${ext === "jpg" ? "jpeg" : ext}`;
}
