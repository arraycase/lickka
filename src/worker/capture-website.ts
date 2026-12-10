import { getDb } from "../db/client.js";
import { eq } from "drizzle-orm";
import { captures, flowSteps, sources } from "../db/schema.js";
import { enqueue, type CaptureWebsitePayload, type RecordWebsitePayload } from "../jobs.js";
import { newId } from "../lib/ids.js";
import {
  autoScroll,
  dismissOverlays,
  extractPage,
  FREEZE_CSS,
  isNavigationError,
  waitForStableUrl,
  newContext,
  pinFixedElements,
  VIEWPORTS,
  type ViewportName,
} from "./browser.js";
import { crop, imageInfo } from "./image.js";
import { fetchIcon } from "./icon.js";
import { createItemFromImage, domainOf, toPixels, upsertSource, dedupeSource } from "./pipeline.js";
import { normaliseUrl } from "../lib/sources.js";
import { getStorage } from "../storage/index.js";

export interface CaptureResult {
  sourceId: string;
  screens: string[];
  /** Sections/components marked as repeats of ones already saved for this site. */
  duplicates?: number;
}

/**
 * Captures a URL at each requested viewport/colour scheme: full-page screenshot, DOM sections,
 * components with computed styles, and page-level design tokens.
 */
export async function captureWebsite(
  p: CaptureWebsitePayload,
  progress: (msg: string) => Promise<void> = async () => {},
): Promise<CaptureResult> {
  const url = normaliseUrl(p.url);
  const viewports: ViewportName[] = p.viewports?.length ? p.viewports : ["desktop", "mobile"];
  const schemes: Array<"light" | "dark"> =
    p.colorScheme === "both" ? ["light", "dark"] : [p.colorScheme === "dark" ? "dark" : "light"];
  const maxHeight = p.maxHeight ?? 15000;
  const domain = domainOf(url);
  const db = await getDb();

  let sourceId: string | null = null;
  const screens: string[] = [];
  const toRecord: Array<{ screenId: string; viewport: ViewportName }> = [];

  for (const vp of viewports) {
    for (const scheme of schemes) {
      await progress(`Capturing ${vp} (${scheme})`);
      const context = await newContext(vp, scheme, url);
      try {
        const page = await context.newPage();
        const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
        if (res && res.status() >= 400) throw new Error(`HTTP ${res.status()} for ${url}`);
        await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});

        // A page that redirects itself after loading destroys the scripts running in it:
        // wait for the URL to settle, and start the preparation over if it moves again.
        let extract!: Awaited<ReturnType<typeof extractPage>>;
        for (let attempt = 1; ; attempt++) {
          const urlBefore = page.url();
          try {
            await waitForStableUrl(page);
            await dismissOverlays(page);
            await autoScroll(page, maxHeight);
            await page.addStyleTag({ content: FREEZE_CSS }).catch(() => {});
            await pinFixedElements(page);
            await page.waitForTimeout(400);
            extract = await extractPage(page, { maxHeight, maxComponents: p.extractComponents === false ? 0 : 60 });
            if (!extract?.url) throw new Error("navigation: page changed while it was read");
            break;
          } catch (err) {
            const navigated = isNavigationError(err) || page.url() !== urlBefore;
            if (attempt >= 3 || !navigated) throw err;
            await progress(`Page navigated during capture, retrying (${vp}, ${scheme})`);
          }
        }
        // At least one full viewport: a short page still shows the whole device screen.
        const pageHeight = Math.min(Math.max(extract.docHeight, VIEWPORTS[vp].viewport.height), maxHeight);
        // Clip to the device width (what the device shows), even if content overflows sideways.
        const clipWidth = Math.min(extract.viewport.w, VIEWPORTS[vp].viewport.width);
        const png = await page.screenshot({
          fullPage: true,
          animations: "disabled",
          caret: "hide",
          type: "png",
          clip: { x: 0, y: 0, width: clipWidth, height: pageHeight },
        });
        const dsf = VIEWPORTS[vp].deviceScaleFactor;

        sourceId ??= await upsertSource({
          kind: "website",
          name: siteName(extract.title, domain, new URL(extract.url).pathname.replace(/\/$/, "") === ""),
          url: new URL(url).origin,
          domain,
          platform: "web",
          fidelity: "real-device",
          meta: { description: extract.meta.description, themeColor: extract.meta.themeColor },
        });
        await fillSourceDetails(sourceId, extract, domain, () => fetchIcon(context.request, extract.meta.icons, new URL(extract.url).origin));

        const captureId = newId("cap");
        await db.insert(captures).values({
          id: captureId,
          sourceId,
          pageUrl: extract.url,
          device: VIEWPORTS[vp].device,
          viewportW: clipWidth,
          viewportH: extract.viewport.h,
          scale: dsf,
          colorScheme: scheme,
          meta: { title: extract.title, docHeight: extract.docHeight, truncated: extract.docHeight > maxHeight },
        });

        const deviceTags = [vp === "desktop" ? "desktop" : vp === "tablet" ? "tablet" : "mobile-web", scheme];
        const common = {
          tags: deviceTags,
          sourceId,
          captureId,
          platform: "web",
          fidelity: "real-device",
          scale: dsf,
          pageUrl: extract.url,
        };
        const screenId = await createItemFromImage(png, {
          ...common,
          kind: "screen",
          title: extract.title || domain,
          tags: deviceTags,
          tokens: { ...extract.tokens, meta: extract.meta, viewport: extract.viewport, deviceScaleFactor: dsf },
          textContent: extract.text,
          status: "pending",
        });
        screens.push(screenId);
        if (scheme === schemes[0]) toRecord.push({ screenId, viewport: vp });
        const flowId = p.flow?.ids[`${vp}:${scheme}`];
        if (flowId) await db.insert(flowSteps).values({ flowId, itemId: screenId, position: p.flow!.position }).onConflictDoNothing();

        const info = await imageInfo(png);
        let pos = 0;
        for (const s of extract.sections) {
          const box = { x: s.x, y: s.y, w: Math.min(s.w, clipWidth), h: s.h };
          const buf = await crop(png, toPixels(box, dsf), info);
          if (!buf) continue;
          await createItemFromImage(buf, {
            ...common,
            kind: "section",
            parentId: screenId,
            type: s.guess,
            title: s.heading,
            bbox: box,
            html: s.html || null,
            textContent: s.text,
            tags: [...deviceTags, ...(s.info ? [`layout-${s.info.layout}`] : [])],
            styleTags: s.styleTags ?? [],
            tokens: s.info ? { section: s.info } : {},
            position: pos++,
            status: "pending",
          });
        }
        pos = 0;
        for (const c of extract.components) {
          const box = { x: c.x, y: c.y, w: c.w, h: c.h };
          const buf = await crop(png, toPixels(box, dsf), info);
          if (!buf) continue;
          await createItemFromImage(buf, {
            ...common,
            kind: "component",
            parentId: screenId,
            type: c.type,
            title: c.text || c.type,
            bbox: box,
            html: c.html,
            textContent: c.text,
            tokens: { styles: c.styles, size: { width: Math.round(c.w), height: Math.round(c.h) } },
            position: pos++,
            status: "pending",
          });
        }
        await enqueue("enrich", { itemId: screenId });
      } finally {
        await context.close().catch(() => {});
      }
    }
  }
  // Collapse the nav, footer and other blocks repeated across this site's pages.
  const duplicates = sourceId! ? await dedupeSource(sourceId!) : 0;
  // Videos take a minute or two per viewport, so they run as their own job after the screenshots.
  if (p.record !== false && toRecord.length)
    await enqueue("record_website", { url, colorScheme: schemes[0], screens: toRecord } satisfies RecordWebsitePayload);
  return { sourceId: sourceId!, screens, duplicates };
}

export { normaliseUrl } from "../lib/sources.js";

/** Sets the app name, tagline and icon on a source the first time we learn them. */
async function fillSourceDetails(
  sourceId: string,
  extract: { title: string; url: string; meta: { description: string | null; siteName: string | null } },
  domain: string,
  getIcon: () => Promise<Buffer | null>,
) {
  const db = await getDb();
  const [src] = await db.select().from(sources).where(eq(sources.id, sourceId));
  if (!src) return;
  const patch: Partial<typeof sources.$inferInsert> = {};
  // Name priority: user edit > og:site_name > home page title > brand part of a sub-page title.
  const rank = { user: 4, site: 3, root: 2, page: 1, none: 0 } as const;
  const meta = (src.meta ?? {}) as { nameFrom?: keyof typeof rank };
  const current = rank[meta.nameFrom ?? (src.name === domain ? "none" : "page")];
  const isRoot = new URL(extract.url).pathname.replace(/\/$/, "") === "";
  const candidate = extract.meta.siteName?.trim()
    ? { name: extract.meta.siteName.trim(), from: "site" as const }
    : { name: siteName(extract.title, domain, isRoot), from: isRoot ? ("root" as const) : ("page" as const) };
  if (candidate.name !== domain && rank[candidate.from] > current) {
    patch.name = candidate.name;
    patch.meta = { ...src.meta, nameFrom: candidate.from };
  }
  if (!src.tagline && extract.meta.description) patch.tagline = extract.meta.description.trim().slice(0, 160);
  if (!src.iconKey) {
    const icon = await getIcon().catch(() => null);
    if (icon) {
      const key = `sources/${sourceId}/icon.png`;
      await getStorage().put(key, icon, "image/png");
      patch.iconKey = key;
    }
  }
  if (Object.keys(patch).length) await db.update(sources).set({ ...patch, updatedAt: new Date() }).where(eq(sources.id, sourceId));
}

/** "Orbit — Analytics for teams" → "Orbit" on the home page; "Sign up — Orbit" → "Orbit" elsewhere. */
function siteName(title: string, domain: string, isRoot = true): string {
  const parts = (title || "").split(/\s[|–—-]\s|\s·\s/).map((t) => t.trim()).filter(Boolean);
  const t = parts.length > 1 ? (isRoot ? parts[0] : parts[parts.length - 1]) : isRoot ? parts[0] : "";
  return t && t.length <= 60 ? t : domain;
}
