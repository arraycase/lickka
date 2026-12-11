import sharp from "sharp";
import type { Bbox, Swatch } from "../db/schema.js";

// Full-page screenshots can be very tall.
sharp.cache(false);
const LIMIT = { limitInputPixels: 400_000_000 };

export interface ImageInfo {
  width: number;
  height: number;
  format: string;
}

export async function imageInfo(buf: Buffer): Promise<ImageInfo> {
  const m = await sharp(buf, LIMIT).metadata();
  return { width: m.width ?? 0, height: m.height ?? 0, format: m.format ?? "unknown" };
}

/** True for an image with more than one frame (an animated GIF or WebP). */
export async function isAnimated(buf: Buffer): Promise<boolean> {
  const m = await sharp(buf, { ...LIMIT, animated: true }).metadata().catch(() => null);
  return (m?.pages ?? 1) > 1;
}

/**
 * Grid/card thumbnail: up to 720px wide (crisp at 2× in a ~360px card), tall images cropped
 * from the top to at most 1:2.25, so a whole phone screen (≈1:2.17) still fits.
 */
export async function makeThumb(buf: Buffer): Promise<Buffer> {
  const { width, height } = await imageInfo(buf);
  const w = Math.min(720, width);
  const scaledH = Math.round((height / width) * w);
  const h = Math.min(scaledH, Math.round(w * 2.25));
  return sharp(buf, LIMIT)
    .resize({ width: w, height: h, fit: "cover", position: "top", withoutEnlargement: false })
    .webp({ quality: 78 })
    .toBuffer();
}

/** Detail-view preview: max 1440px wide, max 12000px tall (WebP limit is 16383). */
export async function makePreview(buf: Buffer): Promise<Buffer> {
  const { width, height } = await imageInfo(buf);
  const w = Math.min(width, 1440);
  let pipeline = sharp(buf, LIMIT).resize({ width: w, withoutEnlargement: true });
  const scaledH = Math.round((height / width) * w);
  if (scaledH > 12000) {
    pipeline = sharp(await pipeline.png().toBuffer(), LIMIT).extract({
      left: 0,
      top: 0,
      width: w,
      height: 12000,
    });
  }
  return pipeline.webp({ quality: 85 }).toBuffer();
}

/** Image for agents (MCP): top part (max 2.5:1), resized to the size Claude reads natively. */
export async function makeAgentImage(buf: Buffer): Promise<Buffer> {
  const info = await imageInfo(buf);
  const h = Math.min(info.height, Math.round(info.width * 2.5));
  const size = claudeImageSize(info.width, h, 2576, 3000);
  return sharp(buf, LIMIT)
    .extract({ left: 0, top: 0, width: info.width, height: h })
    .resize(size.width, size.height, { fit: "fill" })
    .webp({ quality: 82 })
    .toBuffer();
}

/** 64-bit difference hash (hex) for near-duplicate detection. */
export async function dHash(buf: Buffer): Promise<string> {
  const px = await sharp(buf, LIMIT)
    .resize(9, 8, { fit: "fill" })
    .grayscale()
    .raw()
    .toBuffer();
  let bits = "";
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hammingDistance(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

const toHex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Dominant colours via coarse bucketing, merged when perceptually close. */
export async function palette(buf: Buffer, max = 6): Promise<Swatch[]> {
  const { data, info } = await sharp(buf, LIMIT)
    .resize(120, 120, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  const total = info.width * info.height;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bk = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    bk.r += r;
    bk.g += g;
    bk.b += b;
    bk.n++;
    buckets.set(key, bk);
  }
  const sorted = [...buckets.values()]
    .map((b) => ({ r: b.r / b.n, g: b.g / b.n, b: b.b / b.n, n: b.n }))
    .sort((a, b) => b.n - a.n);
  const merged: Array<{ r: number; g: number; b: number; n: number }> = [];
  for (const c of sorted) {
    const near = merged.find((m) => Math.hypot(m.r - c.r, m.g - c.g, m.b - c.b) < 28);
    if (near) near.n += c.n;
    else merged.push({ ...c });
  }
  return merged
    .sort((a, b) => b.n - a.n)
    .filter((c) => c.n / total >= 0.004)
    .slice(0, max)
    .map((c) => ({ hex: toHex(c.r, c.g, c.b), share: Number((c.n / total).toFixed(4)) }));
}

/** Crops a region (in image pixels), clamped to the image bounds. Returns PNG. */
export async function crop(buf: Buffer, box: Bbox, info?: ImageInfo): Promise<Buffer | null> {
  const { width, height } = info ?? (await imageInfo(buf));
  const left = Math.max(0, Math.round(box.x));
  const top = Math.max(0, Math.round(box.y));
  const w = Math.min(width - left, Math.round(box.w));
  const h = Math.min(height - top, Math.round(box.h));
  if (w < 4 || h < 4) return null;
  return sharp(buf, LIMIT).extract({ left, top, width: w, height: h }).png().toBuffer();
}

/**
 * The size Claude processes an image at (high-resolution tier: Claude 4.7+ models),
 * ported from the vision-coordinates guide. Sending exactly this size means returned
 * pixel coordinates map 1:1 onto the sent image.
 */
export function claudeImageSize(
  width: number,
  height: number,
  maxEdge = 2576,
  maxTokens = 4784,
): { width: number; height: number } {
  const fits = (w: number, h: number) =>
    Math.ceil(w / 28) * 28 <= maxEdge &&
    Math.ceil(h / 28) * 28 <= maxEdge &&
    Math.ceil(w / 28) * Math.ceil(h / 28) <= maxTokens;
  if (fits(width, height)) return { width, height };
  if (height > width) {
    const r = claudeImageSize(height, width, maxEdge, maxTokens);
    return { width: r.height, height: r.width };
  }
  const aspect = width / height;
  let lo = 1,
    hi = width;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(bankersRound(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return { width: lo, height: Math.max(bankersRound(lo / aspect), 1) };
}

function bankersRound(x: number): number {
  const f = Math.floor(x);
  const diff = x - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/**
 * Prepares an image for Claude: very tall images are cut to `maxAspect` (top part),
 * then resized to the exact size Claude would use. Returns JPEG/PNG base64 + the
 * scale factor from sent pixels back to original pixels.
 */
export async function forClaude(
  buf: Buffer,
  opts: { maxAspect?: number; maxEdge?: number; maxTokens?: number } = {},
): Promise<{ data: string; mediaType: "image/png" | "image/jpeg"; width: number; height: number; scaleBack: number; croppedHeight: number }> {
  const info = await imageInfo(buf);
  const maxAspect = opts.maxAspect ?? 3;
  let src = buf;
  let srcH = info.height;
  if (info.height / info.width > maxAspect) {
    srcH = Math.round(info.width * maxAspect);
    src = await sharp(buf, LIMIT)
      .extract({ left: 0, top: 0, width: info.width, height: srcH })
      .png()
      .toBuffer();
  }
  const size = claudeImageSize(info.width, srcH, opts.maxEdge, opts.maxTokens);
  const out = await sharp(src, LIMIT)
    .resize(size.width, size.height, { fit: "fill" })
    .jpeg({ quality: 88 })
    .toBuffer();
  return {
    data: out.toString("base64"),
    mediaType: "image/jpeg",
    width: size.width,
    height: size.height,
    scaleBack: info.width / size.width,
    croppedHeight: srcH,
  };
}

/** Normalises any input (gif/avif/heic/…) to PNG or keeps JPEG/WebP/PNG as-is. */
export async function normaliseOriginal(buf: Buffer): Promise<{ body: Buffer; ext: string; contentType: string }> {
  const { format } = await imageInfo(buf);
  if (format === "png") return { body: buf, ext: "png", contentType: "image/png" };
  if (format === "jpeg") return { body: buf, ext: "jpg", contentType: "image/jpeg" };
  if (format === "webp") return { body: buf, ext: "webp", contentType: "image/webp" };
  return { body: await sharp(buf, LIMIT).png().toBuffer(), ext: "png", contentType: "image/png" };
}
