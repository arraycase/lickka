import { getDb } from "../db/client.js";
import { captures } from "../db/schema.js";
import { enqueue, type CaptureWebsitePayload } from "../jobs.js";
import { newId } from "../lib/ids.js";
import {
  autoScroll,
  dismissOverlays,
  extractPage,
  FREEZE_CSS,
  newContext,
  pinFixedElements,
  VIEWPORTS,
  type ViewportName,
} from "./browser.js";
import { crop, imageInfo } from "./image.js";
import { createItemFromImage, domainOf, toPixels, upsertSource } from "./pipeline.js";

export interface CaptureResult {
  sourceId: string;
  screens: string[];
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

  for (const vp of viewports) {
    for (const scheme of schemes) {
      await progress(`Capturing ${vp} (${scheme})`);
      const context = await newContext(vp, scheme, url);
      try {
        const page = await context.newPage();
        const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
        if (res && res.status() >= 400) throw new Error(`HTTP ${res.status()} for ${url}`);
        await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
        await dismissOverlays(page);
        await autoScroll(page, maxHeight);
        await page.addStyleTag({ content: FREEZE_CSS }).catch(() => {});
        await pinFixedElements(page);
        await page.waitForTimeout(400);

        const extract = await extractPage(page, { maxHeight, maxComponents: p.extractComponents === false ? 0 : 60 });
        const pageHeight = Math.min(extract.docHeight, maxHeight);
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
          name: siteName(extract.title, domain),
          url: new URL(url).origin,
          domain,
          platform: "web",
          fidelity: "real-device",
          meta: { description: extract.meta.description, themeColor: extract.meta.themeColor },
        });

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

        const common = {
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
          tags: [vp === "desktop" ? "desktop" : vp === "tablet" ? "tablet" : "mobile-web", scheme],
          tokens: { ...extract.tokens, meta: extract.meta, viewport: extract.viewport, deviceScaleFactor: dsf },
          textContent: extract.text,
          status: "pending",
        });
        screens.push(screenId);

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
  return { sourceId: sourceId!, screens };
}

export function normaliseUrl(input: string): string {
  const s = input.trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

function siteName(title: string, domain: string): string {
  const t = (title || "").split(/\s[|–—-]\s/)[0].trim();
  return t && t.length <= 60 ? t : domain;
}
