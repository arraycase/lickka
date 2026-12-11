import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices, type Browser, type BrowserContext, type Page } from "playwright";
import { config } from "../config.js";

let browserPromise: Promise<Browser> | null = null;

export function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      headless: true,
      executablePath: config.worker.chromiumPath,
      args: ["--hide-scrollbars", "--disable-blink-features=AutomationControlled"],
    });
  }
  return browserPromise;
}

export async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise;
    browserPromise = null;
    await b.close().catch(() => {});
  }
}

export type ViewportName = "desktop" | "tablet" | "mobile";

export const VIEWPORTS: Record<
  ViewportName,
  { device: string; viewport: { width: number; height: number }; deviceScaleFactor: number; isMobile: boolean; hasTouch: boolean; userAgent?: string }
> = {
  desktop: {
    device: "Desktop 1440",
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
  tablet: {
    device: "iPad Pro 11",
    viewport: devices["iPad Pro 11"].viewport,
    deviceScaleFactor: devices["iPad Pro 11"].deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
    userAgent: devices["iPad Pro 11"].userAgent,
  },
  mobile: {
    device: "iPhone 15 Pro",
    viewport: devices["iPhone 15 Pro"].viewport,
    deviceScaleFactor: devices["iPhone 15 Pro"].deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
    userAgent: devices["iPhone 15 Pro"].userAgent,
  },
};

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

/** Saved login session for a site (created with `pnpm login <url>`), if any. */
export function authStatePath(url: string): string | undefined {
  try {
    // in.pinterest.com → pinterest.com, so one login covers regional subdomains.
    const parts = new URL(url).hostname.replace(/^www\./, "").split(".");
    for (let i = 0; i <= parts.length - 2; i++) {
      const file = path.join(config.dataDir, "auth", `${parts.slice(i).join(".")}.json`);
      if (fs.existsSync(file)) return file;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function newContext(
  vp: ViewportName,
  colorScheme: "light" | "dark" = "light",
  forUrl?: string,
  /** Record a video of every page into this folder, at this size; keep the site's own motion. */
  record?: { dir: string; size: { width: number; height: number } },
  /** Recording options: render at this device scale (sharper video), with the site's motion on. */
  opts: { scale?: number; motion?: boolean } = {},
): Promise<BrowserContext> {
  const browser = await getBrowser();
  const v = VIEWPORTS[vp];
  const ctx = await browser.newContext({
    ...(record ? { recordVideo: record } : {}),
    storageState: forUrl ? authStatePath(forUrl) : undefined,
    viewport: v.viewport,
    deviceScaleFactor: opts.scale ?? v.deviceScaleFactor,
    isMobile: v.isMobile,
    hasTouch: v.hasTouch,
    userAgent: v.userAgent ?? DESKTOP_UA,
    colorScheme,
    // Screenshots want the page still; recordings want it as people see it.
    reducedMotion: record || opts.motion ? "no-preference" : "reduce",
    locale: "en-US",
    ignoreHTTPSErrors: true,
  });
  // Functions passed to page.evaluate may reference esbuild's __name helper (tsx keepNames).
  await ctx.addInitScript({ content: "globalThis.__name = globalThis.__name || ((f) => f);" });
  return ctx;
}

/** True for errors thrown because the page navigated while a script was running in it. */
export function isNavigationError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return /Execution context was destroyed|navigation|Target page, context or browser has been closed|frame was detached/i.test(msg);
}

/**
 * Waits until the main frame has not navigated for `quietMs`. Some sites (apple.com) load, then
 * redirect themselves by script (e.g. to a regional page) a second or two later.
 */
export async function waitForStableUrl(page: Page, quietMs = 1500, maxMs = 10_000) {
  let last = Date.now();
  const onNav = (f: { parentFrame(): unknown }) => {
    if (!f.parentFrame()) last = Date.now();
  };
  page.on("framenavigated", onNav);
  try {
    const start = Date.now();
    while (Date.now() - last < quietMs && Date.now() - start < maxMs) await page.waitForTimeout(250);
    await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => {});
    if (Date.now() - start > quietMs + 50)
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  } finally {
    page.off("framenavigated", onNav);
  }
}

const CONSENT_TEXT =
  /^(accept( all)?( cookies)?|allow( all)?( cookies)?|agree|i agree|i accept|got it|ok(ay)?|continue|accept & close|consent|alle akzeptieren|tout accepter|aceptar( todo)?)$/i;

/** Clicks typical cookie/consent buttons (main page + consent iframes), then hides leftovers. */
export async function dismissOverlays(page: Page) {
  for (const frame of page.frames()) {
    try {
      const buttons = frame.getByRole("button", { name: CONSENT_TEXT });
      const count = await buttons.count();
      for (let i = 0; i < Math.min(count, 2); i++) {
        const button = buttons.nth(i);
        // A link styled as a button navigates away (apple.com's region banner "Continue" goes
        // to another country's site): consent buttons never do, so leave links alone.
        const isLink = await button
          .evaluate((el) => {
            const href = el.closest("a[href]")?.getAttribute("href")?.trim() ?? "";
            return href !== "" && !href.startsWith("#") && !/^javascript:/i.test(href);
          })
          .catch(() => true);
        if (isLink) continue;
        await button.click({ timeout: 1500 }).catch(() => {});
      }
    } catch {
      /* frame detached */
    }
  }
  // Fallback: hide fixed/sticky overlays that talk about cookies/consent/privacy.
  await page
    .evaluate(() => {
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        const cs = getComputedStyle(el);
        if ((cs.position === "fixed" || cs.position === "sticky") && el.getBoundingClientRect().top > 80) {
          const t = (el as HTMLElement).innerText || "";
          if (/cookie|consent|gdpr|privacy settings|we use cookies/i.test(t) && t.length < 1500)
            (el as HTMLElement).style.setProperty("display", "none", "important");
        }
      }
    })
    .catch(() => {});
  await page
    .addStyleTag({
      content: `[id*="cookie" i][class], [class*="cookie-banner" i], [class*="consent" i][class*="banner" i],
        #onetrust-banner-sdk, #onetrust-consent-sdk, .cc-window, #CybotCookiebotDialog, [aria-label*="cookie" i][role="dialog"]
        { display: none !important; }`,
    })
    .catch(() => {});
}

/** Scrolls through the page so lazy-loaded content renders, then returns to the top. */
export async function autoScroll(page: Page, maxHeight: number) {
  await page.evaluate(async (max) => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, max); y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  }, maxHeight);
  await page.waitForTimeout(600);
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
}

export const FREEZE_CSS = `*, *::before, *::after {
  animation-duration: 0s !important; animation-delay: 0s !important;
  transition-duration: 0s !important; transition-delay: 0s !important;
  caret-color: transparent !important; scroll-behavior: auto !important; }
::-webkit-scrollbar { display: none !important; }`;

/**
 * Full-page screenshots render sticky/fixed elements at odd positions (especially with mobile
 * emulation). Pin them into the document flow at the top-of-page position instead.
 */
export async function pinFixedElements(page: Page) {
  await page
    .evaluate(() => {
      window.scrollTo(0, 0);
      for (const el of Array.from(document.querySelectorAll("body *")) as HTMLElement[]) {
        const pos = getComputedStyle(el).position;
        if (pos === "sticky") el.style.setProperty("position", "relative", "important");
        else if (pos === "fixed") {
          const r = el.getBoundingClientRect();
          el.style.setProperty("position", "absolute", "important");
          el.style.setProperty("top", `${r.top + window.scrollY}px`, "important");
          el.style.setProperty("bottom", "auto", "important");
        }
      }
    })
    .catch(() => {});
}

const here = path.dirname(fileURLToPath(import.meta.url));
let extractorSource: string | null = null;

/** Runs extract-page.js in the page. */
export async function extractPage(page: Page, opts: { maxHeight: number; maxComponents?: number }) {
  extractorSource ??= fs.readFileSync(path.join(here, "extract-page.js"), "utf8").trim().replace(/;?\s*$/, "");
  return page.evaluate(`${extractorSource}(${JSON.stringify(opts)})`) as Promise<PageExtract>;
}

export interface ExtractedSection {
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
  role: string | null;
  id: string | null;
  heading: string | null;
  guess: string;
  text: string;
  html: string;
  /** Measured layout facts: used for classification and kept as section metadata. */
  info: SectionInfo | null;
  styleTags: string[];
}

export interface SectionInfo {
  layout: "grid" | "split" | "centered" | "two-column" | "stack";
  columns: number;
  repeats: number;
  align: "center" | "left";
  background: string | null;
  theme: "dark" | "light";
  gradient: boolean;
  backgroundImage: boolean;
  heading: string | null;
  headingSize: number | null;
  headingFont: string | null;
  subheading: string | null;
  counts: Record<string, number>;
  height: number;
}

export interface ExtractedComponent {
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  styles: Record<string, string>;
  html: string;
}

export interface PageExtract {
  title: string;
  url: string;
  viewport: { w: number; h: number };
  docWidth: number;
  docHeight: number;
  meta: {
    description: string | null;
    themeColor: string | null;
    ogImage: string | null;
    lang: string | null;
    siteName: string | null;
    icons: Array<{ href: string; rel: string; size: number; type: string }>;
  };
  sections: ExtractedSection[];
  components: ExtractedComponent[];
  tokens: Record<string, unknown>;
  text: string;
}
