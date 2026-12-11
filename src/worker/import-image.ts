import type { APIRequestContext } from "playwright";
import { enqueue, type ImportImagePayload } from "../jobs.js";
import { newContext } from "./browser.js";
import { normaliseUrl } from "./capture-website.js";
import { imageInfo, isAnimated } from "./image.js";
import { createVideoItem } from "./import-video.js";
import { createItemFromImage, detectScale, domainOf, findDuplicate, upsertSource } from "./pipeline.js";

const MIN_SIDE = 300;

interface Candidate {
  url: string;
  /** A <video> on the page (Dribbble and Behance shots are often videos). */
  video?: boolean;
  width: number;
  height: number;
  alt: string;
  rendered: number;
}

/**
 * Imports images from a URL you give it:
 * - a direct image URL → that image
 * - a page URL (Dribbble shot, Pinterest pin, Behance project, any page) → its main image,
 *   or every large image when `allImages` is set. Known CDNs are upgraded to original size.
 */
export async function importImage(
  p: ImportImagePayload,
  progress: (msg: string) => Promise<void> = async () => {},
): Promise<{ sourceId: string; created: string[]; duplicates: string[] }> {
  const url = normaliseUrl(p.url);
  const context = await newContext("desktop", "light", url);
  const created: string[] = [];
  const duplicates: string[] = [];
  try {
    const request = context.request;
    let pageTitle = "";
    let candidates: Candidate[] = [];

    const head = await request.get(url, { timeout: 120_000, maxRedirects: 5 }).catch(() => null);
    const ct = head?.headers()["content-type"] ?? "";
    // A direct link to a video file: import it as a video reference.
    const videoExt = ct.startsWith("video/") ? (ct.includes("webm") ? "webm" : ct.includes("quicktime") ? "mov" : "mp4") : null;
    if (head?.ok() && videoExt) {
      await progress("Converting video");
      const domain = domainOf(url);
      const sourceId = await upsertSource({
        kind: "image",
        name: p.name || domain,
        url,
        domain,
        platform: p.platform ?? "unknown",
        fidelity: p.fidelity ?? "inspiration",
        matchBy: "url",
      });
      const id = await createVideoItem(await head.body(), videoExt, {
        sourceId,
        platform: p.platform ?? "unknown",
        fidelity: p.fidelity ?? "inspiration",
        title: decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, "") || domain,
        pageUrl: url,
        type: p.videoType ?? "upload",
      });
      return { sourceId, created: [id], duplicates };
    }
    if (head?.ok() && ct.startsWith("image/")) {
      candidates = [{ url, width: 0, height: 0, alt: "", rendered: 0 }];
    } else {
      await progress("Opening page");
      const page = await context.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      await page.waitForTimeout(800);
      pageTitle = await page.title();
      candidates = (await page.evaluate(collectCandidates)) as Candidate[];
      if (!p.allImages) candidates = candidates.slice(0, 1);
    }
    if (!candidates.length) throw new Error("No large images found on the page");

    const domain = domainOf(url);
    const sourceId = await upsertSource({
      kind: "image",
      name: p.name || cleanTitle(pageTitle) || domain,
      url,
      domain,
      platform: p.platform ?? "unknown",
      fidelity: p.fidelity ?? "inspiration",
      matchBy: "url",
    });

    let i = 0;
    for (const c of candidates) {
      await progress(`Downloading ${c.video ? "video" : "image"} ${++i}/${candidates.length}`);
      if (c.video) {
        const res = await request.get(c.url, { headers: { referer: url }, timeout: 120_000 }).catch(() => null);
        const vct = res?.headers()["content-type"] ?? "";
        if (!res?.ok() || !(vct.startsWith("video/") || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(c.url))) continue;
        await progress(`Converting video ${i}/${candidates.length}`);
        const ext = vct.includes("webm") || /\.webm(\?|$)/i.test(c.url) ? "webm" : vct.includes("quicktime") ? "mov" : "mp4";
        created.push(
          await createVideoItem(await res.body(), ext, {
            sourceId,
            platform: p.platform ?? "unknown",
            fidelity: p.fidelity ?? "inspiration",
            type: p.videoType ?? "upload",
            title: c.alt || cleanTitle(pageTitle) || null,
            pageUrl: url,
            position: i,
          }),
        );
        continue;
      }
      const buf = await downloadBest(request, c.url, url);
      if (!buf) continue;
      if (await isAnimated(buf)) {
        await progress(`Converting animation ${i}/${candidates.length}`);
        created.push(
          await createVideoItem(buf, "gif", {
            sourceId,
            platform: p.platform ?? "unknown",
            fidelity: p.fidelity ?? "inspiration",
            type: p.videoType ?? "upload",
            title: c.alt || cleanTitle(pageTitle) || null,
            pageUrl: url,
            position: i,
          }),
        );
        continue;
      }
      const info = await imageInfo(buf).catch(() => null);
      if (!info || Math.max(info.width, info.height) < MIN_SIDE) continue;
      const dup = await findDuplicate(buf);
      if (dup) {
        duplicates.push(dup);
        continue;
      }
      const id = await createItemFromImage(buf, {
        sourceId,
        kind: "screen",
        platform: p.platform ?? "unknown",
        fidelity: p.fidelity ?? "inspiration",
        scale: p.fidelity === "real-device" ? detectScale(info.width, p.platform ?? "unknown") : 1,
        title: c.alt || cleanTitle(pageTitle) || null,
        pageUrl: url,
        status: "pending",
        position: i,
      });
      created.push(id);
      await enqueue("enrich", { itemId: id });
    }
    return { sourceId, created, duplicates };
  } finally {
    await context.close().catch(() => {});
  }
}

/** Runs in the page: og:image + every large <img>/<source>, biggest first. */
function collectCandidates(): Candidate[] {
  const out = new Map<string, Candidate>();
  const add = (url: string | null | undefined, width: number, height: number, alt: string, rendered: number) => {
    if (!url || url.startsWith("data:")) return;
    try {
      url = new URL(url, location.href).href;
    } catch {
      return;
    }
    const prev = out.get(url);
    if (!prev || width * height > prev.width * prev.height) out.set(url, { url, width, height, alt, rendered });
  };
  const largestFromSrcset = (srcset: string | null) => {
    if (!srcset) return null;
    let best: { url: string; w: number } | null = null;
    for (const part of srcset.split(",")) {
      const [u, d] = part.trim().split(/\s+/);
      const w = d?.endsWith("w") ? parseInt(d) : d?.endsWith("x") ? parseFloat(d) * 1000 : 1;
      if (!best || w > best.w) best = { url: u, w };
    }
    return best;
  };
  for (const img of Array.from(document.images)) {
    const r = img.getBoundingClientRect();
    const rendered = r.width * r.height;
    if (r.width < 120 || r.height < 120) continue;
    const ss = largestFromSrcset(img.getAttribute("srcset"));
    const pic = img.closest("picture");
    let picBest: { url: string; w: number } | null = null;
    pic?.querySelectorAll("source").forEach((s) => {
      const b = largestFromSrcset(s.getAttribute("srcset"));
      if (b && (!picBest || b.w > picBest.w)) picBest = b;
    });
    const url = (picBest as { url: string } | null)?.url ?? ss?.url ?? img.currentSrc ?? img.src;
    add(url, img.naturalWidth, img.naturalHeight, img.alt || "", rendered);
  }
  // Videos (shots on Dribbble and Behance, product demos): direct files only, not streams.
  for (const v of Array.from(document.querySelectorAll("video"))) {
    const r = v.getBoundingClientRect();
    if (r.width < 120 || r.height < 120) continue;
    const src = [v.currentSrc, v.src, ...Array.from(v.querySelectorAll("source")).map((s) => s.src)].find((u) => u && !u.startsWith("blob:"));
    if (!src) continue;
    try {
      const u = new URL(src, location.href).href;
      if (!out.has(u)) out.set(u, { url: u, video: true, width: v.videoWidth, height: v.videoHeight, alt: v.getAttribute("aria-label") || v.title || "", rendered: r.width * r.height });
    } catch {
      /* ignore */
    }
  }
  const og =
    document.querySelector('meta[property="og:image"]')?.getAttribute("content") ??
    document.querySelector('meta[name="twitter:image"]')?.getAttribute("content");
  const list = Array.from(out.values()).sort((a, b) => b.rendered - a.rendered || b.width * b.height - a.width * a.height);
  // The biggest rendered image is usually the subject; og:image is a fallback.
  if (og && !list.length) add(og, 0, 0, document.title, 0);
  return list.length ? list : Array.from(out.values());
}

/** Original-size variants for common image CDNs, best first. */
export function upgradeUrls(url: string): string[] {
  const urls: string[] = [];
  try {
    const u = new URL(url);
    if (u.hostname === "i.pinimg.com") {
      const m = u.pathname.match(/^\/[^/]+\/(.+)$/);
      if (m) urls.push(`https://i.pinimg.com/originals/${m[1]}`, `https://i.pinimg.com/1200x/${m[1]}`, `https://i.pinimg.com/736x/${m[1]}`);
    } else if (u.hostname.endsWith("dribbble.com") && u.pathname.includes("/userupload/")) {
      urls.push(`${u.origin}${u.pathname}`);
    } else if (u.hostname.includes("behance.net") && u.pathname.includes("/project_modules/")) {
      for (const size of ["source", "max_3840", "max_1200", "1400"])
        urls.push(url.replace(/\/project_modules\/[^/]+\//, `/project_modules/${size}/`));
    }
  } catch {
    /* ignore */
  }
  urls.push(url);
  return [...new Set(urls)];
}

async function downloadBest(request: APIRequestContext, url: string, referer: string): Promise<Buffer | null> {
  for (const candidate of upgradeUrls(url)) {
    const res = await request
      .get(candidate, { headers: { referer, accept: "image/avif,image/webp,image/png,image/*,*/*" }, timeout: 45_000 })
      .catch(() => null);
    if (res?.ok() && (res.headers()["content-type"] ?? "").startsWith("image/")) return res.body();
  }
  return null;
}

function cleanTitle(t: string): string {
  return (t || "").replace(/\s*[|–—-]\s*(Dribbble|Pinterest|Behance).*$/i, "").trim().slice(0, 140);
}
