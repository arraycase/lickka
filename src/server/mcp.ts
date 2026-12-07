import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { enqueue, getJob, listJobs } from "../jobs.js";
import { agentImageKey } from "../lib/keys.js";
import {
  addToCollection,
  createCollection,
  getItem,
  getSource,
  listCollections,
  listSources,
  searchItems,
  similarItems,
  stats,
  type ItemDto,
} from "../queries.js";
import { getStorage } from "../storage/index.js";
import { COMPONENT_TYPES, FIDELITIES, ITEM_KINDS, PLATFORMS, SCREEN_TYPES, SECTION_TYPES, STYLE_TAGS } from "../taxonomy.js";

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
    source: i.sourceName,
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

export function createMcpServer(deps: McpDeps = {}) {
  const server = new McpServer(
    { name: "design-library", version: "0.1.0" },
    {
      instructions:
        "Private design reference library: screens, sections and components captured from websites, apps and inspiration sources. " +
        "Use search_designs to find references, then get_design for the image, measured spec (CSS styles / design tokens, in points) and HTML. " +
        "fidelity='real-device' and 'design-file' items have exact measurements; 'inspiration' items are mood/style references only.",
    },
  );

  server.registerTool(
    "search_designs",
    {
      title: "Search design references",
      description:
        "Search screens, page sections and UI components by text (meaning + keywords) and filters. Returns compact results; call get_design for details and the image.",
      inputSchema: {
        query: z.string().optional().describe("What you are looking for, e.g. 'dark pricing table with toggle'"),
        kind: z.enum(ITEM_KINDS).optional(),
        platform: z.enum(PLATFORMS).optional(),
        fidelity: z.enum(FIDELITIES).optional().describe("real-device / design-file = measurable; inspiration = mood only"),
        type: z
          .string()
          .optional()
          .describe(`Screen, section or component type. Screens: ${SCREEN_TYPES.join(", ")}. Sections: ${SECTION_TYPES.join(", ")}. Components: ${COMPONENT_TYPES.join(", ")}`),
        style: z.enum(STYLE_TAGS).optional(),
        source_id: z.string().optional(),
        collection_id: z.string().optional(),
        limit: z.number().int().optional().describe("Default 10, max 50"),
      },
    },
    async (a) => {
      const embedding = a.query && deps.embedText ? await deps.embedText(a.query) : null;
      const r = await searchItems({
        q: a.query,
        kind: a.kind,
        platform: a.platform,
        fidelity: a.fidelity,
        type: a.type,
        style: a.style,
        sourceId: a.source_id,
        collectionId: a.collection_id,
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
        source: { id: r.source.id, name: r.source.name, url: r.source.url, kind: r.source.kind },
        capture: r.capture && {
          device: r.capture.device,
          viewport: [r.capture.viewportW, r.capture.viewportH],
          scale: r.capture.scale,
          color_scheme: r.capture.colorScheme,
        },
        parent: r.parent ? brief(r.parent) : null,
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
    "list_sources",
    {
      title: "List sources",
      description: "All captured websites, apps and image sources with counts.",
      inputSchema: {},
    },
    async () => {
      const r = await listSources();
      return {
        content: [
          json(r.map((s) => ({ id: s.id, name: s.name, kind: s.kind, platform: s.platform, url: s.url, fidelity: s.fidelity, screens: s.screens, items: s.total }))),
        ],
      };
    },
  );

  server.registerTool(
    "get_source",
    {
      title: "Get a source",
      description: "One website/app/image source with its screens and the design tokens measured on it (colours, fonts, sizes, radii, spacing, CSS variables).",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      const r = await getSource(id);
      if (!r) return { content: [json({ error: "not found" })], isError: true };
      const tokenScreen = r.screens.find((s) => s.tags.includes("desktop")) ?? r.screens[0];
      return {
        content: [
          json({
            source: r.source,
            captures: r.captures.map((c) => ({ id: c.id, page_url: c.pageUrl, device: c.device, color_scheme: c.colorScheme, created_at: c.createdAt })),
            screens: r.screens.map(brief),
            design_tokens: tokenScreen?.tokens ?? null,
          }),
        ],
      };
    },
  );

  server.registerTool(
    "capture",
    {
      title: "Capture new references",
      description:
        "Queue captures of URLs you were explicitly given. kind='website' captures full pages (desktop/tablet/mobile) with sections, components and tokens; kind='image' imports the main image from an image page or direct image URL (Dribbble shot, Pinterest pin, Behance, any page). Returns job ids; poll with job_status.",
      inputSchema: {
        urls: z.array(z.string()).describe("URLs to capture"),
        kind: z.enum(["website", "image"]),
        viewports: z.array(z.enum(["desktop", "tablet", "mobile"])).optional(),
        color_scheme: z.enum(["light", "dark", "both"]).optional(),
        all_images: z.boolean().optional().describe("kind=image: import every large image on the page"),
        fidelity: z.enum(FIDELITIES).optional().describe("kind=image: defaults to inspiration"),
        platform: z.enum(PLATFORMS).optional(),
      },
    },
    async (a) => {
      const ids: string[] = [];
      for (const url of a.urls.slice(0, 50)) {
        ids.push(
          a.kind === "website"
            ? await enqueue("capture_website", { url, viewports: a.viewports, colorScheme: a.color_scheme })
            : await enqueue("import_image", { url, allImages: a.all_images, fidelity: a.fidelity, platform: a.platform }),
        );
      }
      return { content: [json({ queued: ids.length, job_ids: ids, note: "Jobs run on the capture worker; check job_status." })] };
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
    { title: "List collections", description: "Saved boards/collections of references.", inputSchema: {} },
    async () => ({ content: [json(await listCollections())] }),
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
      return { content: [json({ ok: true, collection_id: col.id, collection: col.name })] };
    },
  );

  server.registerTool(
    "library_overview",
    {
      title: "Library overview",
      description: "Counts and the filter values in use (types, platforms, fidelity, styles).",
      inputSchema: {},
    },
    async () => ({ content: [json(await stats())] }),
  );

  return server;
}
