import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { items, sources, type Bbox, type NewItem } from "../db/schema.js";
import { newId } from "../lib/ids.js";
import { refreshSearchText } from "../queries.js";
import { getStorage } from "../storage/index.js";
import { agentImageKey } from "../lib/keys.js";
import { dHash, hammingDistance, imageInfo, makeAgentImage, makePreview, makeThumb, normaliseOriginal, palette } from "./image.js";

export type ItemFields = Omit<
  NewItem,
  "id" | "imageKey" | "previewKey" | "thumbKey" | "width" | "height" | "phash" | "colors"
>;

/**
 * Stores an image (original + preview + thumbnail), computes hash/palette/size and inserts
 * the item row. Returns the new item id.
 */
export async function createItemFromImage(buffer: Buffer, fields: ItemFields): Promise<string> {
  const db = await getDb();
  const storage = getStorage();
  const id = newId("itm");
  const info = await imageInfo(buffer);
  const original = await normaliseOriginal(buffer);
  const base = `items/${id}`;
  const imageKey = `${base}/original.${original.ext}`;
  await storage.put(imageKey, original.body, original.contentType);

  let previewKey: string | null = null;
  if (info.width > 1440 || info.height > 12000 || original.ext === "png") {
    previewKey = `${base}/preview.webp`;
    await storage.put(previewKey, await makePreview(buffer), "image/webp");
  }
  const thumbKey = `${base}/thumb.webp`;
  await storage.put(thumbKey, await makeThumb(buffer), "image/webp");
  // Agent-sized variant served by the MCP server (fits Claude's image limits, no resize needed).
  await storage.put(agentImageKey(id), await makeAgentImage(buffer), "image/webp");

  const [phash, colors] = await Promise.all([dHash(buffer), palette(buffer)]);
  await db.insert(items).values({
    ...fields,
    id,
    imageKey,
    previewKey,
    thumbKey,
    width: info.width,
    height: info.height,
    phash,
    colors,
  });
  await refreshSearchText(id);
  return id;
}

/** Finds an existing screen that is a near-duplicate of this image (same visual hash). */
export async function findDuplicate(buffer: Buffer, maxDistance = 3): Promise<string | null> {
  const db = await getDb();
  const hash = await dHash(buffer);
  const rows = await db
    .select({ id: items.id, phash: items.phash })
    .from(items)
    .where(and(eq(items.kind, "screen"), isNotNull(items.phash)));
  const hit = rows.find((r) => r.phash && hammingDistance(r.phash, hash) <= maxDistance);
  return hit?.id ?? null;
}

const DEVICE_TAGS = ["desktop", "tablet", "mobile-web", "phone"];
const SCHEMES = ["light", "dark"];

/**
 * Marks repeated sections and components of one site as duplicates of the first copy:
 * the nav, footer, cookie bar and nav buttons appear on every page, but the library should
 * list each once. Same kind, type, device and scheme, near-identical image and size.
 * Runs after each capture, so parallel captures of the same site settle on the earliest copy.
 */
export async function dedupeSource(sourceId: string): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select({ id: items.id, kind: items.kind, type: items.type, tags: items.tags, phash: items.phash, bbox: items.bbox })
    .from(items)
    .where(and(eq(items.sourceId, sourceId), inArray(items.kind, ["section", "component"]), isNull(items.duplicateOf), isNotNull(items.phash)))
    .orderBy(asc(items.createdAt), asc(items.position), asc(items.id));
  const canon = new Map<string, typeof rows>();
  const marks = new Map<string, string[]>();
  for (const r of rows) {
    const device = r.tags.find((t) => DEVICE_TAGS.includes(t)) ?? "";
    const scheme = r.tags.find((t) => SCHEMES.includes(t)) ?? "";
    const key = `${r.kind}|${r.type}|${device}|${scheme}`;
    const list = canon.get(key) ?? [];
    const twin = list.find((c) => {
      if (hammingDistance(c.phash!, r.phash!) > (r.kind === "section" ? 6 : 3)) return false;
      if (!c.bbox || !r.bbox) return true;
      const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(6, Math.max(a, b) * 0.05);
      return close(c.bbox.w, r.bbox.w) && close(c.bbox.h, r.bbox.h);
    });
    if (twin) marks.set(twin.id, [...(marks.get(twin.id) ?? []), r.id]);
    else canon.set(key, [...list, r]);
  }
  let n = 0;
  for (const [canonical, dups] of marks) {
    await db.update(items).set({ duplicateOf: canonical }).where(inArray(items.id, dups));
    n += dups.length;
  }
  return n;
}

/**
 * Pixels-per-point for a real-device screenshot, inferred from its width.
 * iPhones at @3x/@2x; Android phones commonly 1080px = 411dp (2.625) or 1440px = 411dp (3.5).
 */
export function detectScale(widthPx: number, platform: string): number {
  const ios3x = [1125, 1170, 1179, 1206, 1242, 1284, 1290, 1320];
  const ios2x = [640, 750, 828];
  if (platform !== "android") {
    if (ios3x.includes(widthPx)) return 3;
    if (ios2x.includes(widthPx)) return 2;
  }
  if (platform === "android") {
    if (widthPx === 1080) return 2.625;
    if (widthPx === 1440) return 3.5;
    if (widthPx === 720) return 2;
  }
  return 1;
}

/** Converts a CSS-pixel box into image pixels for a given device scale factor. */
export function toPixels(b: Bbox, scale: number): Bbox {
  return { x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale };
}

export { domainOf, upsertSource } from "../lib/sources.js";
