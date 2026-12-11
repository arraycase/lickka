/**
 * Motion capture of a captured website, at each viewport it was captured at. Like a design
 * gallery's "interactions", every clip shows ONE thing happening, full-frame and sharp:
 *
 * - intro          the page appearing from blank, with its load animation
 * - hover          moving across the navigation (mega menus), or over a section's cards
 * - click          a menu button, tab, toggle, accordion or hero control being used
 * - cursor         the pointer gliding over the hero/footer (cursor-follow, parallax)
 * - scroll-reveal  a slow, smooth wheel-scroll through one section (reveals, pinned/scroll-linked)
 * - carousel       a carousel's next arrow pressed a few times
 * - transition     clicking an internal nav link and coming back (page transitions)
 * - scroll         a slow scroll-through of the whole page
 *
 * Clips where nothing moved are dropped (except the intro, the scroll-through and transitions).
 * Links and submit buttons are never clicked, except the one internal nav link for the
 * transition; if a click leaves the page anyway, we go back.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Page } from "playwright";
import { getDb } from "../db/client.js";
import { items, sources, type Bbox } from "../db/schema.js";
import type { RecordWebsitePayload } from "../jobs.js";
import { newId } from "../lib/ids.js";
import { deleteItem, refreshSearchText } from "../queries.js";
import { getStorage } from "../storage/index.js";
import { autoScroll, dismissOverlays, newContext, VIEWPORTS } from "./browser.js";
import { embeddingsEnabled, embedImage } from "./embed.js";
import { MOTION_SCRIPT, motionBaseline, motionRead, moved, type Motion } from "./motion.js";
import { createItemFromImage } from "./pipeline.js";
import { Screencast, type Frame } from "./screencast.js";
import { framesToMp4, hasFfmpeg, tempDir } from "./video.js";

export const INTERACTION_KINDS = ["intro", "hover", "click", "cursor", "scroll-reveal", "carousel", "transition", "scroll"] as const;
export type InteractionKind = (typeof INTERACTION_KINDS)[number];
const KIND_LABEL: Record<InteractionKind, string> = {
  intro: "Page load",
  hover: "Hover",
  click: "Click",
  cursor: "Cursor",
  "scroll-reveal": "Scroll reveal",
  carousel: "Carousel",
  transition: "Page transition",
  scroll: "Scroll-through",
};

/** Scroll speeds in CSS px per second: slow enough for reveals and scroll-linked motion to play. */
const REVEAL_SPEED = 220;
const FULL_SCROLL_SPEED = 380;
const MAX_FULL_SCROLL_SECONDS = 75;
const MAX_SECTIONS = 20;
/** Interaction clips (hover/click/carousel/cursor) per page and viewport, at most. */
const MAX_INTERACTIONS = 18;

export interface RecordResult {
  videos: string[];
  sectionClips: number;
  dropped: number;
}

interface Clip {
  kind: InteractionKind;
  label: string;
  file: string;
  poster: Buffer;
  duration: number;
  sectionId?: string;
  did: string[];
}

type Section = { id: string; bbox: Bbox; type: string | null; title: string | null };

const pageKey = (u: string | null | undefined) => (u ?? "").replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();

/** Which of these canonical section ids sit on a screen of the same page URL. */
async function sectionsFromSamePage(pageUrl: string | null, canonicalIds: string[]): Promise<Set<string>> {
  if (!canonicalIds.length || !pageUrl) return new Set();
  const db = await getDb();
  const canon = await db.select({ id: items.id, parentId: items.parentId }).from(items).where(inArray(items.id, canonicalIds));
  const parentIds = [...new Set(canon.map((c) => c.parentId).filter((x): x is string => !!x))];
  if (!parentIds.length) return new Set();
  const parents = await db.select({ id: items.id, pageUrl: items.pageUrl }).from(items).where(inArray(items.id, parentIds));
  const same = new Set(parents.filter((x) => pageKey(x.pageUrl) === pageKey(pageUrl)).map((x) => x.id));
  return new Set(canon.filter((c) => c.parentId && same.has(c.parentId)).map((c) => c.id));
}

export async function recordWebsite(
  p: RecordWebsitePayload,
  progress: (msg: string) => Promise<void> = async () => {},
): Promise<RecordResult> {
  // RECORD_DRY_RUN=1: do everything except encode and save (for testing without ffmpeg).
  const dryRun = process.env.RECORD_DRY_RUN === "1";
  if (!dryRun && !(await hasFfmpeg()))
    throw new Error("ffmpeg is needed to record motion. Install it (winget install Gyan.FFmpeg) or set FFMPEG_PATH, then retry.");
  const db = await getDb();
  const result: RecordResult = { videos: [], sectionClips: 0, dropped: 0 };

  for (const target of p.screens) {
    const [screen] = await db.select().from(items).where(eq(items.id, target.screenId));
    if (!screen) continue;
    const vp = target.viewport;
    const touch = vp !== "desktop";
    const v = VIEWPORTS[vp];
    const [source] = screen.sourceId ? await db.select({ name: sources.name }).from(sources).where(eq(sources.id, screen.sourceId)) : [];
    const site = source?.name || new URL(p.url).hostname.replace(/^www\./, "");
    const rows = await db
      .select({ id: items.id, bbox: items.bbox, type: items.type, title: items.title, duplicateOf: items.duplicateOf })
      .from(items)
      .where(and(eq(items.parentId, screen.id), eq(items.kind, "section")))
      .orderBy(asc(items.position));
    // Repeats of a section saved on another page (nav, footer…) are filmed there, not again.
    // A repeat from an earlier capture of this same page is filmed: it is this page's own section.
    const samePage = await sectionsFromSamePage(screen.pageUrl, rows.map((r) => r.duplicateOf).filter((d): d is string => !!d));
    const sections: Section[] = rows
      .filter((s) => !s.duplicateOf || samePage.has(s.duplicateOf))
      .filter((s): s is typeof s & Section => !!s.bbox && s.bbox.h >= 40)
      .sort((a, b) => a.bbox.y - b.bbox.y);

    const dir = await tempDir();
    // Desktop renders at 2x for a sharp, retina-like recording; phones already are 3x.
    const scale = vp === "desktop" ? 2 : v.deviceScaleFactor;
    const context = await newContext(vp, (p.colorScheme ?? "light") as "light" | "dark", p.url, undefined, { scale, motion: true });
    await context.addInitScript({ content: CURSOR_SCRIPT(touch) });
    await context.addInitScript({ content: MOTION_SCRIPT });
    const clips: Clip[] = [];
    const url = screen.pageUrl ?? p.url;
    try {
      // Warm-up tab: load lazy images into the cache, so the filmed page is a fresh load.
      await progress(`Recording ${vp}: preparing`);
      const warm = await context.newPage();
      await warm.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => {});
      await warm.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
      await autoScroll(warm, 30_000).catch(() => {});
      await warm.close();

      const page = await context.newPage();
      context.on("page", (other) => void (other !== page && other.close().catch(() => {})));
      const vw = page.viewportSize()?.width ?? v.viewport.width;
      const vh = page.viewportSize()?.height ?? v.viewport.height;
      const sc = await Screencast.attach(page, dir, Math.min(2880, Math.round(vw * scale)));
      const origin = () => page.url().split("#")[0];
      let home = "";
      let interactions = 0;

      const save = async (kind: InteractionKind, label: string, frames: Frame[], end: number, did: string[], sectionId?: string) => {
        const file = path.join(dir, `clip-${clips.length}.mp4`);
        if (dryRun) {
          await Screencast.discard(frames);
          return;
        }
        try {
          await framesToMp4(frames, end, file, { maxWidth: 2880, crf: kind === "scroll" ? 22 : 20 });
          // Poster: the settled end for clicks/hovers, the middle for scrolling.
          const pick = kind === "scroll" || kind === "scroll-reveal" ? frames[Math.floor(frames.length / 2)] : frames[frames.length - 1];
          const poster = await fs.readFile(pick.file);
          clips.push({ kind, label, file, poster, duration: end - frames[0].t, sectionId, did });
        } catch (e) {
          console.warn(`[record] encoding ${kind} failed:`, (e as Error).message);
        } finally {
          await Screencast.discard(frames);
        }
      };

      /** Films one interaction; keeps it if something moved (or `always`). */
      const film = async (
        kind: InteractionKind,
        label: string,
        act: () => Promise<string[] | void>,
        opts: { always?: boolean; strict?: boolean; sectionId?: string; settle?: number; baseline?: boolean } = {},
      ) => {
        if (opts.baseline !== false) await motionBaseline(page, 500);
        await sc.start();
        let did: string[] = [];
        try {
          did = (await act()) || [];
        } catch (e) {
          console.warn(`[record] ${kind} "${label}" failed:`, (e as Error).message);
        }
        await page.waitForTimeout(opts.settle ?? 700);
        const m: Motion = await motionRead(page);
        const { frames, end } = await sc.stop();
        // Wandered off (a click navigated)? Come back for the next clip.
        if (home && origin() !== home) {
          await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => page.goto(home).catch(() => {}));
          await page.waitForTimeout(800);
        }
        const keep = opts.always || moved(m, opts.strict);
        const secs = frames.length ? end - frames[0].t : 0;
        console.log(
          `[record] ${vp} ${keep ? "kept   " : "dropped"} ${kind} "${label}" ${secs.toFixed(1)}s ${(frames.length / Math.max(secs, 0.1)).toFixed(0)}fps ` +
            `moved: ${m.elements} el, ${m.added} added, ${m.animations} anim`,
        );
        if (!keep || frames.length < 3) {
          result.dropped++;
          await Screencast.discard(frames);
          return false;
        }
        await save(kind, label, frames, end, did, opts.sectionId);
        return true;
      };

      // ---- 1. Page load
      await progress(`Recording ${vp}: page load`);
      await page.goto(url, { waitUntil: "commit", timeout: 60_000 });
      await sc.start();
      const loadStart = Date.now();
      await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => {});
      // Film until the intro animation settles: nothing changing for 1.5 s, 2.5–9 s in all.
      let last = -1;
      let quietSince = Date.now();
      while (Date.now() - loadStart < 9000) {
        await page.waitForTimeout(250);
        const m = await motionRead(page);
        if (m.mutations + m.animations !== last) {
          last = m.mutations + m.animations;
          quietSince = Date.now();
        } else if (Date.now() - quietSince > 1500 && Date.now() - loadStart > 2500) break;
      }
      {
        const { frames, end } = await sc.stop();
        console.log(`[record] ${vp} kept    intro ${(end - (frames[0]?.t ?? end)).toFixed(1)}s ${frames.length} frames`);
        if (frames.length >= 3) await save("intro", "Page load", frames, end, []);
        else await Screencast.discard(frames);
      }
      home = origin();
      await dismissOverlays(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(500);

      // ---- 2. Navigation: hover across the menu (mega menus), then its menu buttons
      await progress(`Recording ${vp}: navigation`);
      const nav = await findNav(page);
      if (!touch && nav.items.length >= 2) {
        await film(
          "hover",
          "Navigation menu",
          async () => {
            const did: string[] = [];
            await page.mouse.move(Math.max(4, nav.items[0].x - 60), nav.items[0].y + nav.items[0].h / 2, { steps: 4 });
            for (const it of nav.items.slice(0, 7)) {
              await page.mouse.move(it.x + it.w / 2, it.y + it.h / 2, { steps: 22 });
              await page.waitForTimeout(1300);
              did.push(`hover: ${it.label}`);
            }
            await page.mouse.move(vw / 2, vh - 10, { steps: 18 }); // leave the menu, let it close
            return did;
          },
          { settle: 900 },
        );
      }
      for (const b of nav.buttons.slice(0, 2)) {
        await film("click", b.label || "Menu", async () => {
          await press(page, b, touch);
          await page.waitForTimeout(1800);
          await closeOpened(page, b, touch);
          return [`open: ${b.label}`];
        });
      }

      // ---- 3. Hero: cursor effects
      const hero = sections.find((s) => s.type !== "navigation" && s.bbox.h > 200 && s.bbox.y < vh) ?? null;
      if (hero && !touch) {
        await progress(`Recording ${vp}: hero`);
        await film("cursor", "Hero", () => sweep(page, hero.bbox, vw, vh), { strict: true, sectionId: hero.id });
      }

      // ---- 4. Section by section: slow scroll through it, then try what's inside
      const list = sections.slice(0, MAX_SECTIONS);
      for (const [i, s] of list.entries()) {
        await progress(`Recording ${vp}: section ${i + 1} of ${list.length}`);
        const atTop = s === hero || s.type === "navigation";
        const name = s.title || label(s.type) || `Section ${i + 1}`;
        if (!atTop) {
          // Scroll from where we are until the section's end has passed the upper part of the screen.
          const to = Math.max(0, s.bbox.y + s.bbox.h - vh * 0.55);
          const from = await page.evaluate(() => window.scrollY);
          if (to - from > 60) {
            const kept = await film(
              "scroll-reveal",
              name,
              async () => {
                // Unhurried: at least 4 s per section, so its animation can play out.
                await wheelScroll(page, to - from, Math.min(REVEAL_SPEED, (to - from) / 4), vw, vh);
                return [];
              },
              { strict: true, sectionId: s.id, settle: 900 },
            );
            if (kept) result.sectionClips++;
          }
        }
        if (interactions >= MAX_INTERACTIONS) continue;
        // Bring the section into a good spot for its controls (centred if it fits).
        if (!atTop) {
          const y = s.bbox.h < vh ? s.bbox.y - (vh - s.bbox.h) / 2 : s.bbox.y;
          await wheelScroll(page, Math.max(0, y) - (await page.evaluate(() => window.scrollY)), 1400, vw, vh);
          await page.waitForTimeout(400);
        }
        const controls = await findControls(page, s.bbox, i === 0);
        // Clicks: tabs, toggles, accordions, segmented controls, modal openers.
        for (const c of controls.filter((c) => c.kind === "tab" || c.kind === "toggle" || c.kind === "button").slice(0, 3)) {
          if (interactions >= MAX_INTERACTIONS) break;
          const ok = await film(
            "click",
            `${name}: ${c.label}`,
            async () => {
              await press(page, c, touch);
              await page.waitForTimeout(1600);
              if (c.kind === "button") await closeOpened(page, c, touch);
              return [`${c.kind === "tab" ? "tab" : "open"}: ${c.label}`];
            },
            { sectionId: s.id },
          );
          if (ok) interactions++;
        }
        // Carousel: press next a few times.
        const next = controls.find((c) => c.kind === "carousel");
        if (next && interactions < MAX_INTERACTIONS) {
          const ok = await film(
            "carousel",
            name,
            async () => {
              for (let k = 0; k < 3; k++) {
                await press(page, next, touch);
                await page.waitForTimeout(1100);
              }
              return [`next: ${next.label}`];
            },
            { sectionId: s.id },
          );
          if (ok) interactions++;
        }
        // Hover over cards and links in the section (desktop).
        const hovers = controls.filter((c) => c.kind === "hover").slice(0, 4);
        if (!touch && hovers.length && interactions < MAX_INTERACTIONS) {
          const ok = await film(
            "hover",
            name,
            async () => {
              const did: string[] = [];
              for (const h of hovers) {
                await page.mouse.move(h.x + h.w / 2, h.y + h.h / 2, { steps: 18 });
                await page.waitForTimeout(1000);
                did.push(`hover: ${h.label}`);
              }
              await page.mouse.move(vw - 4, 4, { steps: 8 });
              return did;
            },
            { sectionId: s.id, strict: true },
          );
          if (ok) interactions++;
        }
        // Footer / closing call to action: cursor effects.
        if (!touch && i === list.length - 1 && (s.type === "footer" || s.type === "cta") && interactions < MAX_INTERACTIONS) {
          if (await film("cursor", name, () => sweep(page, s.bbox, vw, vh), { strict: true, sectionId: s.id })) interactions++;
        }
      }

      // ---- 5. Full scroll-through on a fresh load, so scroll reveals play again
      await progress(`Recording ${vp}: scroll-through`);
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
      await dismissOverlays(page);
      await page.waitForTimeout(1500);
      home = origin();
      await film(
        "scroll",
        "Full page",
        async () => {
          const h = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
          await wheelScroll(page, h, Math.max(FULL_SCROLL_SPEED, h / MAX_FULL_SCROLL_SECONDS), vw, vh);
          return [];
        },
        { always: true, settle: 1200, baseline: false },
      );

      // ---- 6. Page transition: one internal nav link, then back
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(600);
      const link = (await findNav(page)).links[0];
      if (link) {
        await progress(`Recording ${vp}: page transition`);
        const before = origin();
        home = ""; // this clip leaves the page on purpose
        await film(
          "transition",
          link.label,
          async () => {
            await press(page, link, touch);
            await page.waitForLoadState("domcontentloaded", { timeout: 20_000 }).catch(() => {});
            await page.waitForTimeout(3000);
            if (origin() === before) return [];
            await page.goBack({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => {});
            await page.waitForTimeout(2500);
            return [`open: ${link.label}`, "back"];
          },
          { always: true, baseline: false },
        );
      }
      await page.close();
    } finally {
      await context.close().catch(() => {});
    }

    // ---- Save: replace this screen's earlier recordings with the new clips.
    if (dryRun) {
      await fs.rm(dir, { recursive: true, force: true });
      continue;
    }
    try {
      await progress(`Saving ${vp} clips`);
      const storage = getStorage();
      const deviceTag = vp === "desktop" ? "desktop" : vp === "tablet" ? "tablet" : "mobile-web";
      const old = await db
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.parentId, screen.id), eq(items.kind, "video"), inArray(items.type, [...INTERACTION_KINDS, "page-load"])));
      for (const o of old) await deleteItem(o.id);
      await db
        .update(items)
        .set({ videoKey: null, duration: null })
        .where(and(eq(items.parentId, screen.id), eq(items.kind, "section")));

      const sectionHasClip = new Set<string>();
      for (const c of clips) {
        const videoKey = `videos/${newId("vid")}.mp4`;
        await storage.put(videoKey, await fs.readFile(c.file), "video/mp4");
        const title =
          c.kind === "intro" || c.kind === "scroll" ? `${site} · ${KIND_LABEL[c.kind]}` : `${site} · ${KIND_LABEL[c.kind]}: ${c.label}`;
        const videoId = await createItemFromImage(c.poster, {
          kind: "video",
          type: c.kind,
          parentId: screen.id,
          sourceId: screen.sourceId,
          captureId: screen.captureId,
          platform: screen.platform,
          fidelity: screen.fidelity,
          designType: "website",
          title: title.slice(0, 140),
          tags: [deviceTag, "interaction", c.kind, ...(p.colorScheme ? [p.colorScheme] : [])],
          scale,
          pageUrl: screen.pageUrl,
          textContent: [c.label, ...c.did].join(" · "),
          tokens: { interaction: { kind: c.kind, label: c.label, did: c.did, sectionId: c.sectionId ?? null } },
          videoKey,
          duration: c.duration,
          status: "enriched",
        });
        result.videos.push(videoId);
        // A section's first clip (its scroll reveal, usually) also plays on the section itself.
        if (c.sectionId && !sectionHasClip.has(c.sectionId)) {
          sectionHasClip.add(c.sectionId);
          await db
            .update(items)
            .set({
              videoKey,
              duration: c.duration,
              tokens: sql`${items.tokens} || ${JSON.stringify({ interaction: { kind: c.kind, did: c.did } })}::jsonb`,
            })
            .where(and(eq(items.id, c.sectionId), eq(items.kind, "section")));
        }
        if (embeddingsEnabled()) {
          const embedding = await embedImage(c.poster).catch(() => null);
          if (embedding) await db.update(items).set({ embedding }).where(eq(items.id, videoId));
        }
        await refreshSearchText(videoId);
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  return result;
}

const label = (t: string | null) => (t ? t.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "");

/**
 * Scrolls like a person with a mouse wheel: many small wheel events with ease-in-out speed.
 * Smooth-scroll libraries (Lenis, Locomotive) only follow wheel input, not scrollTo jumps.
 */
async function wheelScroll(page: Page, distance: number, speed: number, vw: number, vh: number) {
  if (Math.abs(distance) < 4) return;
  // Driven by the clock, not a step count: each wheel event takes a variable time to process.
  const ms = Math.max(500, (Math.abs(distance) / speed) * 1000);
  const ease = (t: number) => 0.5 - Math.cos(Math.PI * Math.min(1, t)) / 2;
  await page.mouse.move(vw * 0.5, vh * 0.55).catch(() => {});
  const before = await page.evaluate(() => window.scrollY);
  const t0 = Date.now();
  let done = 0;
  let checked = false;
  let direct = false;
  while (true) {
    const t = (Date.now() - t0) / ms;
    const target = distance * ease(t);
    if (direct) await page.evaluate((y) => window.scrollTo(0, y), before + target);
    else await page.mouse.wheel(0, target - done).catch(() => {});
    done = target;
    if (t >= 1) break;
    await page.waitForTimeout(16);
    // Some pages (and mobile emulation) ignore wheel events: scroll the window directly instead.
    if (!checked && Date.now() - t0 > 250) {
      checked = true;
      direct = Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2;
    }
  }
  await page.waitForTimeout(250);
}

/** A slow figure-of-eight over a box, for cursor-follow, magnetic and parallax effects. */
async function sweep(page: Page, box: Bbox, vw: number, vh: number) {
  const scrollY = await page.evaluate(() => window.scrollY);
  const top = Math.max(0, box.y - scrollY);
  const h = Math.max(120, Math.min(vh - top, box.h));
  const cy = top + h / 2;
  const ry = Math.min(h / 3, 220);
  await page.mouse.move(vw * 0.15, cy, { steps: 6 });
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const a = t * Math.PI * 2;
    await page.mouse.move(vw / 2 + Math.sin(a) * vw * 0.36, cy + Math.sin(a * 2) * ry, { steps: 3 });
    await page.waitForTimeout(45);
  }
  return ["cursor: sweep"];
}

type Target = { x: number; y: number; w: number; h: number; label: string; kind: string };

async function press(page: Page, t: Target, touch: boolean) {
  const x = t.x + t.w / 2;
  const y = t.y + t.h / 2;
  if (touch) await page.touchscreen.tap(x, y).catch(() => {});
  else {
    await page.mouse.move(x, y, { steps: 16 });
    await page.waitForTimeout(250);
    await page.mouse.click(x, y).catch(() => {});
  }
}

/** Closes whatever a click opened (menu, modal, dropdown): Escape, then the same button again. */
async function closeOpened(page: Page, t: Target, touch: boolean) {
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(700);
  const stillOpen = await page
    .evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest("[aria-expanded]")?.getAttribute("aria-expanded") === "true",
      { x: t.x + t.w / 2, y: t.y + t.h / 2 },
    )
    .catch(() => false);
  if (stillOpen) {
    await press(page, t, touch);
    await page.waitForTimeout(800);
  }
}

/** Top navigation: its items (to hover), its menu buttons (to click) and internal links (transition). */
function findNav(page: Page): Promise<{ items: Target[]; buttons: Target[]; links: Target[] }> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const text = (el: Element) => {
      const t = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ");
      // "Solutions Solutions" (a visible label plus a hidden copy) → "Solutions"
      const half = t.slice(0, t.length / 2).trim();
      return (t.length > 3 && t === `${half} ${half}` ? half : t).slice(0, 40);
    };
    const shown = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.1 && r.width >= 8 && r.height >= 8;
    };
    const box = (el: Element, kind: string) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, label: text(el) || el.tagName.toLowerCase(), kind };
    };
    const inBar = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom < 160 && r.left >= 0 && r.right <= vw && r.width < vw * 0.4;
    };
    const roots = Array.from(document.querySelectorAll("header, nav, [role=navigation], [role=banner]")).filter(
      (el) => el.getBoundingClientRect().top < 160,
    );
    const els = new Set<Element>();
    for (const root of roots)
      for (const el of Array.from(root.querySelectorAll("a[href], button, [role=button], [aria-haspopup], [aria-expanded]"))) els.add(el);
    const all = [...els].filter((el) => shown(el) && inBar(el));
    // Outermost only (a button inside a link counts once).
    const top = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
    const isLink = (el: Element) => {
      const a = el.closest("a[href]");
      const href = a?.getAttribute("href") || "";
      return !!a && !href.startsWith("#") && !/^javascript:/i.test(href);
    };
    const items = top.filter((el) => text(el).length > 1 && text(el).length < 30).map((el) => box(el, "hover"));
    const buttons = top
      .filter(
        (el) =>
          !isLink(el) &&
          (el.hasAttribute("aria-expanded") || el.hasAttribute("aria-haspopup") || /menu|navigation|open/i.test(text(el) + " " + (el.className?.toString?.() ?? ""))),
      )
      .map((el) => box(el, "button"));
    const SKIP = /log ?in|sign ?(in|up)|register|account|cart|checkout|download|contact|demo|book|buy|trial|get started|subscribe|home/i;
    const links = top
      .filter((el) => {
        const a = el.closest("a[href]") as HTMLAnchorElement | null;
        if (!a || !isLink(el)) return false;
        try {
          const u = new URL(a.href, location.href);
          return (
            u.origin === location.origin &&
            u.pathname !== location.pathname &&
            u.pathname !== "/" &&
            !a.querySelector("img, svg") && // a logo, not a menu link
            !SKIP.test(text(el) + " " + u.pathname) &&
            a.target !== "_blank"
          );
        } catch {
          return false;
        }
      })
      .map((el) => box(el, "link"));
    items.sort((a, b) => a.x - b.x);
    return { items: items as never, buttons: buttons as never, links: links as never };
  });
}

/** Controls in the visible part of a section (viewport coordinates). */
function findControls(page: Page, box: Bbox, isTop: boolean): Promise<Target[]> {
  return page.evaluate(
    ({ box, isTop }) => {
      const top = box.y - window.scrollY;
      const inBox = (r: DOMRect) =>
        r.width >= 10 &&
        r.height >= 10 &&
        r.top >= Math.max(0, top - 2) &&
        r.bottom <= Math.min(window.innerHeight, top + box.h + 2) &&
        r.left >= 0 &&
        r.right <= window.innerWidth &&
        r.width < window.innerWidth * 0.7;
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
      const visible = (el: Element) => {
        const cs = getComputedStyle(el);
        return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.1 && (isTop || !pinned(el));
      };
      const out: Array<{ x: number; y: number; w: number; h: number; kind: string; label: string }> = [];
      const seen = new Set<Element>();
      const add = (el: Element, kind: string) => {
        if (seen.has(el) || !visible(el)) return;
        const r = el.getBoundingClientRect();
        if (!inBox(r)) return;
        for (const s of seen) if (s.contains(el) || el.contains(s)) return;
        seen.add(el);
        out.push({ x: r.left, y: r.top, w: r.width, h: r.height, kind, label: label(el) || el.tagName.toLowerCase() });
      };
      const CAROUSEL = /\b(next|forward|scroll right|slide)\b|[›→❯]/i;
      const RISKY = /delete|remove|unsubscribe|log ?(in|out)|sign ?(in|up|out)|register|pay|purchase|buy|submit|send|accept|decline|reject|cookie/i;
      for (const el of Array.from(document.querySelectorAll('[role="tab"]'))) if (el.getAttribute("aria-selected") !== "true") add(el, "tab");
      for (const el of Array.from(document.querySelectorAll("button, [role=button]")))
        if (!navigates(el) && CAROUSEL.test(label(el) + " " + (el.className?.toString?.() ?? ""))) add(el, "carousel");
      for (const el of Array.from(
        document.querySelectorAll('summary, button[aria-expanded], [role="button"][aria-expanded], [role="switch"], [role="radio"]'),
      ))
        if (!navigates(el) && !el.closest("header, nav")) add(el, "toggle");
      // Other buttons that don't navigate: "show more", copy, modal openers, hero widgets.
      for (const el of Array.from(document.querySelectorAll("button, [role=button]")))
        if (!navigates(el) && !el.closest("header, nav, form") && !RISKY.test(label(el))) add(el, "button");
      // Hover targets: the biggest cards/links, in reading order.
      const hovers = Array.from(document.querySelectorAll("a[href], [class*=card i], figure, article"))
        .filter((el) => !seen.has(el) && visible(el))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => inBox(r) && r.width > 60 && r.height > 40)
        .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)
        .slice(0, 8)
        .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
      for (const { el } of hovers) if (out.filter((o) => o.kind === "hover").length < 4) add(el, "hover");
      return out as never;
    },
    { box, isTop },
  );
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
