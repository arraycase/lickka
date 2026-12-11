import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Storage, the job queue and the database are mocked: these tests cover how media gets in.
const mem = vi.hoisted(() => ({
  files: new Map<string, { body: Buffer; contentType: string }>(),
  jobs: [] as Array<{ type: string; payload: Record<string, unknown> }>,
  videos: [] as Array<{ body: Buffer; ext: string; fields: Record<string, unknown> }>,
  search: [] as Array<Record<string, unknown>>,
}));

vi.mock("../src/storage/index.js", async (orig) => ({
  ...(await orig<typeof import("../src/storage/index.js")>()),
  getStorage: () => ({
    put: async (key: string, body: Buffer, contentType: string) => void mem.files.set(key, { body, contentType }),
    get: async (key: string) => mem.files.get(key) ?? null,
    delete: async (key: string) => void mem.files.delete(key),
    url: (key: string) => `/files/${key}`,
  }),
}));
vi.mock("../src/jobs.js", async (orig) => ({
  ...(await orig<typeof import("../src/jobs.js")>()),
  enqueue: vi.fn(async (type: string, payload: Record<string, unknown>) => (mem.jobs.push({ type, payload }), `job_${mem.jobs.length}`)),
}));
vi.mock("../src/db/client.js", async (orig) => ({
  ...(await orig<typeof import("../src/db/client.js")>()),
  getDb: async () => ({ insert: () => ({ values: async () => {} }), update: () => ({ set: () => ({ where: async () => {} }) }) }),
}));
vi.mock("../src/lib/sources.js", async (orig) => ({
  ...(await orig<typeof import("../src/lib/sources.js")>()),
  upsertSource: vi.fn(async () => "src_test"),
}));
vi.mock("../src/worker/import-video.js", async (orig) => ({
  ...(await orig<typeof import("../src/worker/import-video.js")>()),
  createVideoItem: vi.fn(async (body: Buffer, ext: string, fields: Record<string, unknown>) => (mem.videos.push({ body, ext, fields }), "itm_video")),
}));
vi.mock("../src/queries.js", async (orig) => ({
  ...(await orig<typeof import("../src/queries.js")>()),
  searchItems: vi.fn(async (p: Record<string, unknown>) => (mem.search.push(p), { mode: "keyword", total: 0, textMatches: 0, items: [] })),
}));

const { config } = await import("../src/config.js");
const { createApp } = await import("../src/server/app.js");
const { createMcpServer } = await import("../src/server/mcp.js");
const { runJob } = await import("../src/worker/index.js");
const { isAnimated } = await import("../src/worker/image.js");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");

const saved = structuredClone({ server: config.server, auth: config.auth });
beforeEach(() => {
  mem.files.clear();
  mem.jobs = [];
  mem.videos = [];
  mem.search = [];
  // Local mode: no token, no Google sign-in.
  config.server.apiToken = "";
  config.auth.firebase.projectId = "";
});
afterEach(() => {
  config.server.apiToken = saved.server.apiToken;
  config.auth.firebase.projectId = saved.auth.firebase.projectId;
});

const MB = 1024 * 1024;
const frame = (color: string) => sharp({ create: { width: 8, height: 8, channels: 3, background: color } }).png().toBuffer();
const animatedGif = async () => sharp(await Promise.all([frame("#f00"), frame("#00f")]), { join: { animated: true } }).gif().toBuffer();

describe("uploads in parts (files over Netlify's 6 MB request limit)", () => {
  const app = () => createApp();
  const put = (path: string, body: Buffer) => app().request(path, { method: "PUT", body: new Uint8Array(body), headers: { "content-type": "application/octet-stream" } });

  it("stores each part, and refuses bad ids, indexes and sizes", async () => {
    expect((await put("/api/uploads/parts/up_abcdefgh12/0", Buffer.alloc(10, 1))).status).toBe(200);
    expect(mem.files.get("uploads/parts/up_abcdefgh12/0")?.body.length).toBe(10);
    expect((await put("/api/uploads/parts/../0", Buffer.alloc(10))).status).not.toBe(200);
    expect((await put("/api/uploads/parts/nope/0", Buffer.alloc(10))).status).toBe(400);
    expect((await put("/api/uploads/parts/up_abcdefgh12/-1", Buffer.alloc(10))).status).toBe(400);
    expect((await put("/api/uploads/parts/up_abcdefgh12/9999", Buffer.alloc(10))).status).toBe(400);
    expect((await put("/api/uploads/parts/up_abcdefgh12/1", Buffer.alloc(4 * MB + 1))).status).toBe(413);
  });

  it("queues a chunked video as a UI interaction by default, or as another clip when asked", async () => {
    const send = async (videoType?: string) => {
      const fd = new FormData();
      fd.set("appId", "src_existing");
      fd.set("chunked", JSON.stringify([{ upload: "up_abcdefgh12", name: "hover.mp4", type: "video/mp4", size: 9 * MB, parts: 3 }]));
      if (videoType) fd.set("videoType", videoType);
      return app().request("/api/uploads", { method: "POST", body: fd });
    };
    const r = await send();
    expect(r.status).toBe(200);
    expect(mem.jobs).toHaveLength(1);
    expect(mem.jobs[0]).toMatchObject({
      type: "process_upload",
      payload: { upload: "up_abcdefgh12", parts: 3, filename: "hover.mp4", videoType: "ui-interaction", sourceId: "src_existing" },
    });
    expect(String(mem.jobs[0].payload.key)).toMatch(/^uploads\/itm_\w+\.mp4$/);
    await send("upload");
    expect(mem.jobs[1].payload.videoType).toBe("upload");
  });

  it("ignores chunked entries with made-up ids or too many parts", async () => {
    const fd = new FormData();
    fd.set("appId", "src_existing");
    fd.set("chunked", JSON.stringify([{ upload: "../../etc", name: "a.mp4", size: 1, parts: 1 }, { upload: "up_abcdefgh12", name: "b.mp4", size: 1, parts: 5000 }]));
    expect((await app().request("/api/uploads", { method: "POST", body: fd })).status).toBe(400);
    expect(mem.jobs).toHaveLength(0);
  });

  it("the worker joins the parts in order, makes the video and cleans up", async () => {
    const parts = [Buffer.from("aaa"), Buffer.from("bbb"), Buffer.from("cc")];
    parts.forEach((b, i) => mem.files.set(`uploads/parts/up_abcdefgh12/${i}`, { body: b, contentType: "application/octet-stream" }));
    const result = await runJob({
      id: "job_1",
      type: "process_upload",
      payload: { key: "uploads/itm_x.mp4", filename: "hover.mp4", sourceId: "src_1", fidelity: "inspiration", platform: "unknown", upload: "up_abcdefgh12", parts: 3, videoType: "ui-interaction" },
    } as never);
    expect(result).toEqual({ itemId: "itm_video" });
    expect(mem.videos[0].body.toString()).toBe("aaabbbcc");
    expect(mem.videos[0].fields).toMatchObject({ type: "ui-interaction", title: "hover" });
    expect([...mem.files.keys()].filter((k) => k.startsWith("uploads/"))).toEqual([]);
  });
});

describe("animated GIFs", () => {
  it("are told apart from still images", async () => {
    expect(await isAnimated(await animatedGif())).toBe(true);
    expect(await isAnimated(await sharp(await frame("#0f0")).gif().toBuffer())).toBe(false);
    expect(await isAnimated(await frame("#0f0"))).toBe(false);
  });

  it("an uploaded animated GIF becomes a UI interaction video", async () => {
    mem.files.set("uploads/itm_g.gif", { body: await animatedGif(), contentType: "image/gif" });
    await runJob({
      id: "job_2",
      type: "process_upload",
      payload: { key: "uploads/itm_g.gif", filename: "toggle.gif", sourceId: "src_1", fidelity: "inspiration", platform: "unknown", videoType: "ui-interaction" },
    } as never);
    expect(mem.videos).toHaveLength(1);
    expect(mem.videos[0]).toMatchObject({ ext: "gif", fields: { type: "ui-interaction", title: "toggle" } });
  });
});

describe("MCP", () => {
  async function connect() {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createMcpServer();
    await server.connect(a);
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(b);
    return client;
  }
  const text = (r: unknown) => JSON.parse((r as { content: Array<{ text: string }> }).content[0].text);

  it("searches interaction videos by kind, or all of them", async () => {
    const c = await connect();
    await c.callTool({ name: "search_designs", arguments: { interaction: "hover" } });
    expect(mem.search[0]).toMatchObject({ kind: "video", type: ["hover"] });
    await c.callTool({ name: "search_designs", arguments: { interaction: "any", query: "toggle" } });
    expect(mem.search[1].kind).toBe("video");
    expect(mem.search[1].type).toContain("ui-interaction");
    expect(mem.search[1].type).not.toContain("upload");
  });

  it("upload_media stores base64 files and queues them, videos as UI interactions", async () => {
    const c = await connect();
    const r = await c.callTool({
      name: "upload_media",
      arguments: { files: [{ filename: "spinner.gif", data_base64: (await animatedGif()).toString("base64") }], page_url: "https://dribbble.com/shots/1" },
    });
    expect(text(r)).toMatchObject({ queued: 1, app_id: "src_test" });
    expect(mem.jobs[0]).toMatchObject({ type: "process_upload", payload: { filename: "spinner.gif", videoType: "ui-interaction", pageUrl: "https://dribbble.com/shots/1" } });
    expect(mem.files.get(String(mem.jobs[0].payload.key))?.contentType).toBe("image/gif");
  });

  it("upload_media refuses other file types and files over 3 MB", async () => {
    const c = await connect();
    const bad = await c.callTool({ name: "upload_media", arguments: { files: [{ filename: "notes.txt", data_base64: "aGk=" }] } });
    expect(bad.isError).toBe(true);
    const big = await c.callTool({ name: "upload_media", arguments: { files: [{ filename: "a.mp4", data_base64: Buffer.alloc(3 * MB + 1).toString("base64") }] } });
    expect(big.isError).toBe(true);
    expect(mem.jobs).toHaveLength(0);
  });

  it("lists the new tool and the interaction filter", async () => {
    const c = await connect();
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name)).toContain("upload_media");
    const search = tools.find((t) => t.name === "search_designs")!;
    expect(JSON.stringify(search.inputSchema)).toContain("ui-interaction");
  });
});
