/**
 * Recordings of a captured website, at each viewport it was captured at:
 *
 * - a page load: the page appearing from blank, with its intro animation, saved as a "video" item;
 * - a scroll-through: a smooth top-to-bottom scroll of a freshly loaded page (so scroll-reveal
 *   animations play on camera), saved as a "video" item;
 * - how each section works: the page is recorded while every section is brought into view and its
 *   controls are tried (hover on desktop, tabs, accordions, carousel arrows). Each section gets
 *   its own clip, cut from that recording.
 *
 * Links and submit buttons are never clicked; if a click leaves the page anyway, we go back.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Page } from "playwright";
import { getDb } from "../db/client.js";
import { items, type Bbox } from "../db/schema.js";
import type { RecordWebsitePayload } from "../jobs.js";
import { newId } from "../lib/ids.js";
import { deleteItem, refreshSearchText } from "../queries.js";
import { getStorage } from "../storage/index.js";
import { autoScroll, dismissOverlays, newContext, VIEWPORTS, type ViewportName } from "./browser.js";
import { embeddingsEnabled, embedImage } from "./embed.js";
import { createItemFromImage } from "./pipeline.js";
import { frameAt, hasFfmpeg, probe, tempDir, toMp4 } from "./video.js";

/** Longest scroll-through we keep, and the slowest scroll speed (CSS px per second). */
const MAX_SCROLL_SECONDS = 40;
const SCROLL_SPEED = 650;
const MAX_SECTIONS = 30;

export interface RecordResult {
  videos: string[];
  sectionClips: number;
}

/** How long we film the page appearing, at most (intro animations rarely run longer). */
const PAGE_LOAD_SECONDS = 7;

export async function recordWebsite(
  p: RecordWebsitePayload,
  progress: (msg: string) => Promise<void> = async () => {},
): Promise<RecordResult> {
  const db = await getDb();
  const ffmpeg = await hasFfmpeg();
  const result: RecordResult = { videos: [], sectionClips: 0 };

  for (const target of p.screens) {
    const [screen] = await db.select().from(items).where(eq(items.id, target.screenId));
    if (!screen) continue;
    const vp = target.viewport;
    const v = VIEWPORTS[vp];
    const sections = (
      await db
        .select({ id: items.id, bbox: items.bbox, type: items.type, title: items.title })
        .from(items)
        .where(and(eq(items.parentId, screen.id), eq(items.kind, "section")))
        .orderBy(asc(items.position))
    ).filter((s): s is typeof s & { bbox: Bbox } => !!s.bbox && s.bbox.h >= 40);

    const dir = await tempDir();
    // The browser records at the viewport's CSS size (a bigger frame only adds empty margins).
    const size = { width: v.viewport.width, height: v.viewport.height };
    const context = await newContext(vp, (p.colorScheme ?? "light") as "light" | "dark", p.url, { dir, size });
    await context.addInitScript({ content: CURSOR_SCRIPT(vp !== "desktop") });

    let marks: { load: [number, number]; scroll: [number, number]; sections: Array<{ id: string; start: number; end: number; did: string[]; crop: { y: number; h: number } }> } | null = null;
    let videoPath: string | null = null;
    try {
      const url = screen.pageUrl ?? p.url;
      // 1. Warm-up tab: scroll the page once so lazy images are in the browser cache, then close it.
      // The recording below is a fresh load, so scroll-reveal animations haven't fired yet.
      await progress(`Recording ${vp}: preparing`);
      const warm = await context.newPage();
      await warm.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => {});
      await warm.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
      await autoScroll(warm, 30_000).catch(() => {});
      await warm.close();

      await progress(`Recording ${vp}: page load`);
      const page = await context.newPage();
      const born = Date.now();
      // Pages a click opens in a new tab are closed straight away.
      context.on("page", (other) => void (other !== page && other.close().catch(() => {})));
      const at = () => (Date.now() - born) / 1000;
      const loadStart = at();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => {});
      // Let the intro animation finish.
      await page.waitForTimeout(Math.max(1500, (PAGE_LOAD_SECONDS - (at() - loadStart)) * 1000));
      const loadEnd = Math.min(at(), loadStart + PAGE_LOAD_SECONDS + 4);
      await dismissOverlays(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(600);

      await progress(`Recording ${vp}: scroll-through`);
      const scrollStart = at();
      await page.waitForTimeout(700);
      await smoothScroll(page, "bottom");
      await page.waitForTimeout(900);
      const scrollEnd = at();

      const done: Array<{ id: string; start: number; end: number; did: string[]; crop: { y: number; h: number } }> = [];
      const list = sections.slice(0, MAX_SECTIONS);
      for (const [i, s] of list.entries()) {
        await progress(`Recording ${vp}: section ${i + 1} of ${list.length}`);
        // The first section below the nav is the hero: sweep the pointer over it for cursor effects.
        const sweep = vp === "desktop" && i === list.findIndex((x) => x.type !== "navigation" && x.bbox.h > 200);
        const r = await recordSection(page, s.bbox, vp !== "desktop", at, sweep).catch(() => null);
        if (r) done.push({ id: s.id, ...r });
      }
      marks = { load: [loadStart, loadEnd], scroll: [scrollStart, scrollEnd], sections: done };
      const video = page.video();
      await page.close();
      videoPath = video ? await video.path() : null;
    } finally {
      await context.close().catch(() => {});
    }
    if (!videoPath || !marks) {
      await fs.rm(dir, { recursive: true, force: true });
      continue;
    }

    try {
      await progress(`Saving ${vp} videos`);
      const storage = getStorage();
      const deviceTag = vp === "desktop" ? "desktop" : vp === "tablet" ? "tablet" : "mobile-web";
      const saveClip = async (type: "scroll" | "page-load", range: [number, number], label: string) => {
        // Recording again replaces this page's earlier clip of the same type.
        const old = await db
          .select({ id: items.id })
          .from(items)
          .where(and(eq(items.parentId, screen.id), eq(items.kind, "video"), eq(items.type, type)));
        for (const o of old) await deleteItem(o.id);
        let file = videoPath!;
        let ext = "webm";
        if (ffmpeg) {
          file = path.join(dir, `${type}.mp4`);
          await toMp4(videoPath!, file, { start: range[0], end: range[1], maxWidth: size.width, crf: 26 });
          ext = "mp4";
        } else if (type !== "scroll") return; // without ffmpeg we can't cut, so only the whole recording is kept
        const videoKey = `videos/${newId("vid")}.${ext}`;
        await storage.put(videoKey, await fs.readFile(file), ext === "mp4" ? "video/mp4" : "video/webm");
        const duration = ffmpeg ? (await probe(file)).duration : range[1] - range[0];
        // The page-load poster is its last frame (the settled page), the scroll-through's its first.
        const poster = ffmpeg ? await frameAt(file, type === "page-load" ? Math.max(0, duration - 0.3) : 0.3) : null;
        const posterBuf = poster ?? (await firstScreenOf(screen.previewKey ?? screen.imageKey));
        if (!posterBuf) return;
        const videoId = await createItemFromImage(posterBuf, {
          kind: "video",
          type,
          parentId: screen.id,
          sourceId: screen.sourceId,
          captureId: screen.captureId,
          platform: screen.platform,
          fidelity: screen.fidelity,
          designType: "website",
          title: `${screen.title ?? "Page"} · ${label}`,
          tags: [deviceTag, type, ...(type === "scroll" ? ["scroll-reveal"] : ["intro-animation"]), ...(p.colorScheme ? [p.colorScheme] : [])],
          scale: 1,
          pageUrl: screen.pageUrl,
          textContent: screen.textContent,
          videoKey,
          duration,
          status: "enriched",
        });
        result.videos.push(videoId);
        if (embeddingsEnabled()) {
          const embedding = await embedImage(posterBuf).catch(() => null);
          if (embedding) await db.update(items).set({ embedding }).where(eq(items.id, videoId));
        }
        await refreshSearchText(videoId);
      };
      await saveClip("page-load", marks.load, "page load");
      await saveClip("scroll", marks.scroll, "scroll-through");

      // 2. One clip per section, cut from the same recording.
      if (ffmpeg) {
        for (const m of marks.sections) {
          const out = path.join(dir, `${m.id}.mp4`);
          try {
            // Crop to the section unless it fills (nearly) the whole frame anyway.
            const crop = m.crop.h < size.height - 40 ? { x: 0, y: m.crop.y, w: size.width, h: m.crop.h } : undefined;
            await toMp4(videoPath, out, { start: m.start, end: m.end, maxWidth: size.width, crf: 27, crop });
            const key = `items/${m.id}/interaction.mp4`;
            await storage.put(key, await fs.readFile(out), "video/mp4");
            await db
              .update(items)
              .set({
                videoKey: key,
                duration: m.end - m.start,
                tokens: sql`${items.tokens} || ${JSON.stringify({ interaction: { did: m.did } })}::jsonb`,
              })
              .where(eq(items.id, m.id));
            result.sectionClips++;
          } catch (e) {
            console.warn("[record] clip failed for", m.id, (e as Error).message);
          }
        }
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  return result;
}

async function firstScreenOf(key: string | null): Promise<Buffer | null> {
  if (!key) return null;
  const f = await getStorage().get(key);
  return f?.body ?? null;
}

/** Scrolls smoothly to a document y (or the bottom), at a steady speed people can follow. */
async function smoothScroll(page: Page, to: number | "bottom", opts: { maxSeconds?: number; minSeconds?: number } = {}) {
  await page.evaluate(
    async ({ to, speed, maxSeconds, minSeconds }) => {
      const doc = document.scrollingElement ?? document.documentElement;
      const from = window.scrollY;
      const target = to === "bottom" ? doc.scrollHeight - window.innerHeight : Math.min(to, doc.scrollHeight - window.innerHeight);
      const distance = Math.max(0, target) - from;
      if (Math.abs(distance) < 2) return;
      const seconds = Math.min(maxSeconds, Math.max(minSeconds, Math.abs(distance) / speed));
      const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      // Long scrolls move at a steady speed with short eases at the ends; short hops ease fully.
      const steady = seconds > 2.5;
      await new Promise<void>((done) => {
        const t0 = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, (now - t0) / (seconds * 1000));
          const k = steady ? (t < 0.08 ? ease(t / 0.16) * 0.16 : t > 0.92 ? 1 - ease((1 - t) / 0.16) * 0.16 : t) : ease(t);
          window.scrollTo(0, from + distance * k);
          // Lazy content can make the page grow while we scroll.
          if (t < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
    },
    { to, speed: SCROLL_SPEED, maxSeconds: opts.maxSeconds ?? MAX_SCROLL_SECONDS, minSeconds: opts.minSeconds ?? 0.5 },
  );
}

type Control = { x: number; y: number; w: number; h: number; kind: "tab" | "toggle" | "carousel" | "hover"; label: string; index: number };

/** Brings one section into view and tries its controls. Returns its time range in the recording. */
async function recordSection(page: Page, box: Bbox, touch: boolean, at: () => number, sweep = false) {
  const vh = page.viewportSize()?.height ?? 900;
  const vw = page.viewportSize()?.width ?? 1440;
  // Short sections are centred; tall ones start at their top.
  const y = box.h < vh ? box.y - (vh - box.h) / 2 : box.y;
  await smoothScroll(page, Math.max(0, y), { maxSeconds: 1.2, minSeconds: 0.45 });
  const start = at();
  const origin = page.url().split("#")[0];
  // Where the section sits in the frame, so its clip can be cropped to it.
  const scrollY = await page.evaluate(() => window.scrollY);
  const top = Math.max(0, Math.round(box.y - scrollY));
  const crop = { y: top, h: Math.max(80, Math.min(vh - top, Math.round(box.h))) };
  await page.waitForTimeout(700);

  const controls = await findControls(page, box);
  const did: string[] = [];
  const deadline = Date.now() + 9000;
  const safe = async () => {
    if (page.url().split("#")[0] !== origin) {
      await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => page.goto(origin));
      await page.waitForTimeout(600);
      return false;
    }
    return true;
  };

  if (sweep && !touch) {
    // A slow figure-of-eight across the section, for cursor-follow and parallax effects.
    const cy = crop.y + crop.h / 2;
    const ry = Math.min(crop.h / 3, 220);
    await page.mouse.move(vw * 0.15, cy, { steps: 4 });
    for (let t = 0; t <= 1; t += 0.04) {
      const a = t * Math.PI * 2;
      await page.mouse.move(vw / 2 + Math.sin(a) * vw * 0.35, cy + Math.sin(a * 2) * ry, { steps: 3 });
      await page.waitForTimeout(40);
    }
    did.push("cursor: sweep");
  }
  if (!touch) {
    for (const c of controls.filter((c) => c.kind === "hover").slice(0, 4)) {
      if (Date.now() > deadline) break;
      await page.mouse.move(c.x + c.w / 2, c.y + c.h / 2, { steps: 14 });
      await page.waitForTimeout(550);
      did.push(`hover: ${c.label}`);
    }
  }
  const clicks = [
    ...controls.filter((c) => c.kind === "tab").slice(0, 4),
    ...controls.filter((c) => c.kind === "toggle").slice(0, 2),
    ...controls.filter((c) => c.kind === "carousel").slice(0, 1),
  ];
  for (const c of clicks) {
    if (Date.now() > deadline) break;
    const times = c.kind === "carousel" ? 2 : 1;
    for (let k = 0; k < times; k++) {
      const p = { x: c.x + c.w / 2, y: c.y + c.h / 2 };
      if (touch) await page.touchscreen.tap(p.x, p.y).catch(() => {});
      else {
        await page.mouse.move(p.x, p.y, { steps: 10 });
        await page.mouse.click(p.x, p.y).catch(() => {});
      }
      await page.waitForTimeout(900);
      if (!(await safe())) return { start, end: at(), did, crop };
    }
    did.push(`${c.kind === "carousel" ? "next" : c.kind === "tab" ? "tab" : "open"}: ${c.label}`);
  }
  if (!did.length) await page.waitForTimeout(900);
  // Park the pointer outside the content so the next section starts clean.
  if (!touch) await page.mouse.move(vw - 4, 4, { steps: 4 });
  await page.waitForTimeout(250);
  return { start, end: at(), did, crop };
}

/** Visible controls inside the section's box (viewport coordinates). */
function findControls(page: Page, box: Bbox): Promise<Control[]> {
  return page.evaluate((box) => {
    const top = box.y - window.scrollY;
    const inBox = (r: DOMRect) =>
      r.width >= 10 && r.height >= 10 && r.top >= Math.max(0, top - 2) && r.bottom <= Math.min(window.innerHeight, top + box.h + 2) &&
      r.left >= 0 && r.right <= window.innerWidth && r.width < window.innerWidth * 0.7;
    const label = (el: Element) =>
      ((el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ")).slice(0, 40);
    const navigates = (el: Element) => {
      const a = el.closest("a[href]");
      if (a) {
        const href = a.getAttribute("href") || "";
        if (!href.startsWith("#") && !href.startsWith("javascript:")) return true;
      }
      const b = el.closest("button, input");
      return !!b && (b.getAttribute("type") === "submit" || (b.tagName === "BUTTON" && !b.getAttribute("type") && !!b.closest("form")));
    };
    // A sticky header sits over every section once scrolled: its links belong to the nav only.
    const pinned = (el: Element) => {
      for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
        const pos = getComputedStyle(n).position;
        if (pos === "fixed" || pos === "sticky") return true;
      }
      return false;
    };
    const isTop = box.y < 8;
    const visible = (el: Element) => {
      const cs = getComputedStyle(el);
      return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.1 && (isTop || !pinned(el));
    };
    const out: Array<{ x: number; y: number; w: number; h: number; kind: string; label: string; index: number }> = [];
    const seen = new Set<Element>();
    const add = (el: Element, kind: string) => {
      if (seen.has(el) || !visible(el)) return;
      const r = el.getBoundingClientRect();
      if (!inBox(r)) return;
      // Skip anything inside a control we already have.
      for (const s of seen) if (s.contains(el) || el.contains(s)) return;
      seen.add(el);
      out.push({ x: r.left, y: r.top, w: r.width, h: r.height, kind, label: label(el) || el.tagName.toLowerCase(), index: out.length });
    };
    const CAROUSEL = /\b(next|previous|prev|forward|back|scroll right|scroll left|slide)\b|[›‹→←❯❮]/i;
    for (const el of Array.from(document.querySelectorAll('[role="tab"]'))) add(el, "tab");
    for (const el of Array.from(document.querySelectorAll('summary, button[aria-expanded], [role="button"][aria-expanded]'))) {
      if (!navigates(el) && !el.closest("header, nav")) add(el, "toggle");
    }
    for (const el of Array.from(document.querySelectorAll("button, [role=button]"))) {
      if (!navigates(el) && CAROUSEL.test(label(el) + " " + (el.className?.toString?.() ?? ""))) add(el, "carousel");
    }
    // Hover targets: buttons, links and cards, left to right, top to bottom.
    const hovers = Array.from(document.querySelectorAll("a[href], button, [role=button], [class*=card i]"))
      .filter((el) => !seen.has(el) && visible(el))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => inBox(r))
      .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
    // Spread over the section instead of four links in a row.
    const step = Math.max(1, Math.floor(hovers.length / 4));
    for (let i = 0; i < hovers.length && out.filter((o) => o.kind === "hover").length < 4; i += step) add(hovers[i].el, "hover");
    return out as never;
  }, box);
}

/** A visible pointer (desktop) or tap ripple (touch) drawn into the page, so videos show what was done. */
const CURSOR_SCRIPT = (touch: boolean) => `(() => {
  const install = () => {
    if (document.getElementById("__rec_cursor")) return;
    const c = document.createElement("div");
    c.id = "__rec_cursor";
    c.style.cssText = "position:fixed;left:0;top:0;width:${touch ? 34 : 18}px;height:${touch ? 34 : 18}px;margin:-${touch ? 17 : 9}px 0 0 -${touch ? 17 : 9}px;border-radius:50%;" +
      "background:rgba(20,20,20,.28);border:2px solid rgba(255,255,255,.95);box-shadow:0 1px 6px rgba(0,0,0,.35);" +
      "pointer-events:none;z-index:2147483647;opacity:0;transition:opacity .2s, transform .15s;";
    document.documentElement.appendChild(c);
    const show = (x, y) => { c.style.left = x + "px"; c.style.top = y + "px"; c.style.opacity = "1"; };
    ${
      touch
        ? `addEventListener("touchstart", (e) => { const t = e.touches[0]; if (!t) return; show(t.clientX, t.clientY);
             c.style.transform = "scale(.7)"; setTimeout(() => { c.style.transform = "scale(1)"; c.style.opacity = "0"; }, 450); }, true);`
        : `addEventListener("mousemove", (e) => show(e.clientX, e.clientY), true);
           addEventListener("mousedown", () => { c.style.transform = "scale(.7)"; }, true);
           addEventListener("mouseup", () => { c.style.transform = "scale(1)"; }, true);`
    }
  };
  if (document.documentElement) install(); else addEventListener("DOMContentLoaded", install);
  addEventListener("DOMContentLoaded", install);
})();`;
