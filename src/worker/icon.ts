import type { APIRequestContext } from "playwright";
import sharp from "sharp";

type IconLink = { href: string; rel: string; size: number; type: string };

/** Ranks icon links: apple-touch-icon first, then large PNG/SVG icons, then anything else. */
export function rankIcons(icons: IconLink[], origin: string): string[] {
  const score = (i: IconLink) => {
    const rel = i.rel.toLowerCase();
    let s = i.size || (i.type.includes("svg") || i.href.endsWith(".svg") ? 512 : 16);
    if (rel.includes("apple-touch-icon")) s += 1000;
    if (rel.includes("mask-icon")) s -= 2000; // monochrome Safari pinned-tab icons
    if (i.href.endsWith(".ico")) s -= 100;
    return s;
  };
  const ranked = [...icons].sort((a, b) => score(b) - score(a)).map((i) => i.href);
  ranked.push(`${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`);
  return [...new Set(ranked)];
}

/** Extracts the largest PNG image embedded in a .ico file (most modern favicons embed PNG). */
export function pngFromIco(buf: Buffer): Buffer | null {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  let best: { size: number; offset: number; length: number } | null = null;
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 16;
    if (o + 16 > buf.length) break;
    const size = buf[o] || 256;
    const length = buf.readUInt32LE(o + 8);
    const offset = buf.readUInt32LE(o + 12);
    if (offset + length > buf.length) continue;
    const isPng = buf.subarray(offset, offset + 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (isPng && (!best || size > best.size)) best = { size, offset, length };
  }
  return best ? buf.subarray(best.offset, best.offset + best.length) : null;
}

/** Downloads the best icon and returns a 256×256 PNG, or null. */
export async function fetchIcon(request: APIRequestContext, icons: IconLink[], origin: string): Promise<Buffer | null> {
  for (const url of rankIcons(icons, origin)) {
    const res = await request.get(url, { timeout: 15_000 }).catch(() => null);
    if (!res?.ok()) continue;
    let body: Buffer | null = await res.body().catch(() => null);
    if (!body?.length) continue;
    if (url.endsWith(".ico") || (res.headers()["content-type"] ?? "").includes("icon")) body = pngFromIco(body) ?? body;
    try {
      const img = sharp(body, { density: 300 });
      const meta = await img.metadata();
      if (!meta.width || meta.width < 16) continue;
      return await img
        .resize(256, 256, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
    } catch {
      /* not decodable (e.g. BMP-only .ico): try the next one */
    }
  }
  return null;
}
