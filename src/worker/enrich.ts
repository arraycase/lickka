import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { guessCategory, pageStyleTags } from "../lib/classify.js";
import { config } from "../config.js";
import { getDb } from "../db/client.js";
import { items, sources, type Item } from "../db/schema.js";
import { refreshSearchText } from "../queries.js";
import { getStorage } from "../storage/index.js";
import {
  APP_CATEGORIES,
  DESIGN_TYPES,
  COMPONENT_TYPES,
  PLATFORMS,
  SCREEN_PATTERNS,
  SECTION_TYPES,
  STYLE_TAGS,
  UI_ELEMENTS,
} from "../taxonomy.js";
import { classifyDesign } from "./classify-design.js";
import { embedImage, embeddingsEnabled } from "./embed.js";
import { crop, forClaude, imageInfo } from "./image.js";
import { createItemFromImage } from "./pipeline.js";

/* ------------------------------------------------------------ schema */

const ScreenSchema = z.object({
  is_ui: z.boolean().describe("true if this is a UI design/screenshot; false for photos, illustrations or unrelated images"),
  platform: z.enum(PLATFORMS),
  design_type: z
    .enum(DESIGN_TYPES)
    .describe("What the image is: an app screen, a website, a dashboard, a UI kit sheet, an illustration, a photo…"),
  type: z.enum(SCREEN_PATTERNS).describe("The single screen pattern that best describes this screen"),
  title: z.string().describe("Short descriptive title, e.g. 'Fintech onboarding – connect bank'"),
  description: z
    .string()
    .describe("2-4 sentences on layout, hierarchy, typography, colour and notable details a designer would reference"),
  patterns: z
    .array(z.enum(SCREEN_PATTERNS))
    .describe("Every screen pattern that applies (1-4), including the primary type"),
  elements: z.array(z.enum(UI_ELEMENTS)).describe("UI elements clearly visible on the screen"),
  style: z.array(z.enum(STYLE_TAGS)),
  tags: z
    .array(z.string())
    .describe("Free tags: design techniques (e.g. 'bento grid', 'sticky CTA'), industry, mood"),
  quality: z.number().describe("Design quality as a reference, 1 (poor) to 5 (excellent)"),
});

const SectionSchema = z.object({
  index: z.number().describe("Section number as given in the prompt"),
  type: z.enum(SECTION_TYPES),
  title: z.string(),
  description: z.string().describe("1-2 sentences: layout and what makes it notable"),
  tags: z.array(z.string()),
});

const ComponentSchema = z.object({
  type: z.enum(COMPONENT_TYPES),
  label: z.string().describe("Short label, e.g. 'Primary CTA button', 'Bottom tab bar'"),
  x: z.number().describe("Left edge in pixels of the provided image"),
  y: z.number().describe("Top edge in pixels of the provided image"),
  w: z.number().describe("Width in pixels"),
  h: z.number().describe("Height in pixels"),
});

const AppSchema = z.object({
  category: z.enum(APP_CATEGORIES).describe("Category of the product this screen belongs to"),
  tagline: z.string().describe("What the product is, in under 12 words, e.g. 'Banking app for freelancers'"),
});

const ResultSchema = z.object({
  app: AppSchema,
  screen: ScreenSchema,
  sections: z.array(SectionSchema),
  components: z.array(ComponentSchema),
});
type Result = z.infer<typeof ResultSchema>;

const SYSTEM = `You are a senior product designer cataloguing a private design reference library.
For each image set you receive, classify and describe it precisely so other designers and coding agents can find it and reproduce its style.
Be concrete about layout, spacing rhythm, typography (serif/sans, weight contrast, scale), colour usage, corner radii, depth and imagery.
Screens are tagged the way Mobbin tags them: screen patterns (what the screen is for, e.g. Login, Checkout, Settings & Preferences) and UI elements (what it is made of, e.g. Tab Bar, Bottom Sheet, Card).
Use the closest allowed enum value; use "other" or "misc" only when nothing fits.`;

/* ------------------------------------------------------------ client */

let client: Anthropic | null = null;
export function claudeEnabled() {
  return Boolean(config.claude.apiKey || process.env.ANTHROPIC_AUTH_TOKEN);
}
function claude() {
  client ??= new Anthropic();
  return client;
}

/* ------------------------------------------------------------ main */

/**
 * Enriches a screen and its children: CLIP embeddings, Claude tags/descriptions, and (for
 * images without DOM data) component detection with crops.
 */
export async function enrichItem(itemId: string, progress: (m: string) => Promise<void> = async () => {}) {
  const db = await getDb();
  const [screen] = await db.select().from(items).where(eq(items.id, itemId));
  if (!screen) return { skipped: "missing" };
  const children = await db
    .select()
    .from(items)
    .where(eq(items.parentId, itemId))
    .orderBy(asc(items.kind), asc(items.position));
  const storage = getStorage();
  const load = async (it: Item) => (await storage.get(it.imageKey!))?.body ?? null;
  const screenBuf = await load(screen);
  if (!screenBuf) throw new Error("Image file missing for " + itemId);

  let tagged = false;
  let usage: Record<string, number> | undefined;
  if (claudeEnabled()) {
    await progress("Tagging with Claude");
    const sections = children.filter((c) => c.kind === "section");
    const r = await tagWithClaude(screen, screenBuf, sections, load);
    usage = r.usage;
    await applyResult(screen, screenBuf, sections, r.result);
    tagged = true;
  }

  // Mark DOM-derived children done; untagged ones stay searchable by DOM text.
  await db
    .update(items)
    .set({ status: tagged ? "enriched" : "skipped" })
    .where(and(eq(items.parentId, itemId)));
  if (!tagged) {
    // Without Claude: derive Mobbin-style tags from the DOM extraction.
    const elements = [...new Set(children.filter((c) => c.kind === "component" && c.type).map((c) => c.type!))];
    const sectionTypes = new Set(children.filter((c) => c.kind === "section").map((c) => c.type));
    const patterns: string[] = [];
    if (screen.pageUrl && screen.platform === "web") {
      const path = new URL(screen.pageUrl).pathname.replace(/\/$/, "");
      if (!path) patterns.push("landing");
      if (/pric/.test(path) || sectionTypes.has("pricing")) patterns.push("pricing");
      if (/login|sign-?in/.test(path)) patterns.push("login");
      if (/sign-?up|register|join/.test(path)) patterns.push("signup");
      if (/forgot|reset-?password/.test(path)) patterns.push("forgot-password");
      if (/welcome|get-?started/.test(path)) patterns.push("welcome-get-started");
      if (/onboard|setup/.test(path)) patterns.push("onboarding");
      if (/checkout/.test(path)) patterns.push("checkout");
      if (/search/.test(path)) patterns.push("search");
      if (/blog/.test(path)) patterns.push("blog");
      if (/docs/.test(path)) patterns.push("docs");
      if (/about/.test(path)) patterns.push("about");
      if (/contact/.test(path)) patterns.push("contact");
    }
    const sectionItems = children.filter((c) => c.kind === "section");
    const styleTags = screen.platform === "web" && sectionItems.length ? pageStyleTags(sectionItems, screen.colors ?? []) : [];
    await db
      .update(items)
      .set({
        status: "skipped",
        elements,
        patterns,
        ...(styleTags.length && !screen.styleTags.length ? { styleTags } : {}),
        ...(screen.type ? {} : { type: patterns[0] ?? null }),
      })
      .where(eq(items.id, itemId));
    // A site with no category yet gets a rule-based one from its words (Claude can overwrite it).
    if (screen.platform === "web") {
      const [src] = await db.select().from(sources).where(eq(sources.id, screen.sourceId));
      if (src && !src.category) {
        const meta = (screen.tokens as { meta?: { description?: string | null } }).meta;
        const category = guessCategory({ title: src.name, description: meta?.description ?? src.tagline, text: screen.textContent });
        if (category)
          await db
            .update(sources)
            .set({ category, meta: { ...(src.meta as object), categoryFrom: "rules" } })
            .where(eq(sources.id, src.id));
      }
    }
  }

  if (embeddingsEnabled()) {
    await progress("Computing embeddings");
    const all = await db
      .select()
      .from(items)
      .where(and(isNull(items.embedding), eq(items.parentId, itemId)));
    for (const it of [screen, ...all]) {
      if (it.embedding?.length) continue;
      const buf = it.id === screen.id ? screenBuf : await load(it);
      if (!buf) continue;
      try {
        const embedding = await embedImage(buf);
        await db.update(items).set({ embedding }).where(eq(items.id, it.id));
      } catch (e) {
        console.warn("[embed] failed for", it.id, (e as Error).message);
        break;
      }
    }
  }

  // What the image is and its visual style (free, local CLIP; keeps labels people set).
  await progress("Classifying design type and style");
  try {
    await classifyDesign(itemId);
  } catch (e) {
    console.warn("[classify] failed for", itemId, (e as Error).message);
  }

  for (const id of [itemId, ...children.map((c) => c.id)]) await refreshSearchText(id);
  return { tagged, usage };
}

async function tagWithClaude(
  screen: Item,
  screenBuf: Buffer,
  sections: Item[],
  load: (it: Item) => Promise<Buffer | null>,
) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  const hasSections = sections.length > 0;
  let detectScale = 1;
  let detectSize = { width: 0, height: 0, croppedHeight: 0 };

  if (hasSections) {
    // Web page: one small overview + numbered section crops (DOM already gives components).
    const overview = await forClaude(screenBuf, { maxAspect: 4, maxTokens: 1600 });
    content.push({ type: "text", text: `Overview of the whole page (${screen.pageUrl ?? ""}):` });
    content.push({ type: "image", source: { type: "base64", media_type: overview.mediaType, data: overview.data } });
    const chosen = sections.slice(0, config.claude.maxSectionsPerCall);
    for (const [i, s] of chosen.entries()) {
      const buf = await load(s);
      if (!buf) continue;
      const img = await forClaude(buf, { maxAspect: 2.5, maxTokens: 1400 });
      content.push({
        type: "text",
        text: `Section ${i} — DOM guess: ${s.type ?? "unknown"}${s.title ? `, heading: "${s.title}"` : ""}`,
      });
      content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } });
    }
    content.push({
      type: "text",
      text:
        `Classify the page as "screen" and each numbered section (use its number as index). ` +
        `Return an empty "components" array — components were already extracted from the DOM.` +
        (screen.textContent ? `\n\nPage text (truncated): ${screen.textContent.slice(0, 1500)}` : ""),
    });
  } else {
    const img = await forClaude(screenBuf, { maxAspect: 3 });
    detectScale = img.scaleBack;
    detectSize = { width: img.width, height: img.height, croppedHeight: img.croppedHeight };
    content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } });
    content.push({
      type: "text",
      text:
        `Classify this image as "screen" (sections: empty array). If it is UI, also list up to 16 distinct, ` +
        `reusable components (buttons, cards, inputs, nav/tab bars, list items, chips…) with tight bounding boxes ` +
        `in absolute pixels of this ${img.width}×${img.height} image. Prefer one example per component style.`,
    });
  }

  const response = await claude().beta.messages.parse({
    model: config.claude.model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { effort: config.claude.effort, format: betaZodOutputFormat(ResultSchema) },
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to tag this image");
  if (response.stop_reason === "max_tokens") throw new Error("Tagging response was cut off (max_tokens)");
  const result = response.parsed_output;
  if (!result) throw new Error("Could not parse tagging result");
  return {
    result: { ...result, _detect: { scale: detectScale, ...detectSize } } as Result & {
      _detect: { scale: number; width: number; height: number; croppedHeight: number };
    },
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
    },
  };
}

async function applyResult(
  screen: Item,
  screenBuf: Buffer,
  sections: Item[],
  r: Result & { _detect: { scale: number; width: number; height: number; croppedHeight: number } },
) {
  const db = await getDb();
  const s = r.screen;
  const uniq = (a: string[]) => [...new Set(a.map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const [src] = await db.select().from(sources).where(eq(sources.id, screen.sourceId));
  if (src && s.is_ui) {
    const patch: Partial<typeof sources.$inferInsert> = {};
    if (!src.category) patch.category = r.app.category;
    if (!src.tagline && src.kind !== "image") patch.tagline = r.app.tagline;
    if (src.platform === "unknown" && s.platform !== "unknown") patch.platform = s.platform;
    if (Object.keys(patch).length) await db.update(sources).set(patch).where(eq(sources.id, src.id));
  }
  const domElements = (
    await db.select({ type: items.type }).from(items).where(and(eq(items.parentId, screen.id), eq(items.kind, "component")))
  ).map((c) => c.type ?? "");
  await db
    .update(items)
    .set({
      type: s.type,
      title: screen.kind === "screen" && screen.fidelity === "real-device" && screen.title ? screen.title : s.title,
      description: s.description,
      patterns: uniq([s.type, ...s.patterns]),
      elements: uniq([...s.elements, ...domElements]).filter((e) => e !== "other"),
      styleTags: uniq(s.style),
      tags: uniq([...(screen.tags ?? []), ...s.tags]),
      quality: Math.max(1, Math.min(5, Math.round(s.quality))),
      isUi: s.is_ui ? 1 : 0,
      // Claude's design type wins over CLIP's, but never over a person's label.
      ...(screen.classification?.from === "user"
        ? {}
        : {
            designType: s.design_type,
            classification: {
              from: "claude" as const,
              stylesFrom: "claude" as const,
              scores: [{ value: s.design_type, score: 1 }],
              styles: [],
              measured: [],
              needsReview: false,
              examples: 0,
              at: new Date().toISOString(),
            },
          }),
      platform: screen.platform === "unknown" ? s.platform : screen.platform,
      status: "enriched",
      error: null,
    })
    .where(eq(items.id, screen.id));

  const chosen = sections.slice(0, config.claude.maxSectionsPerCall);
  for (const sec of r.sections) {
    const target = chosen[Math.round(sec.index)];
    if (!target) continue;
    await db
      .update(items)
      .set({
        type: sec.type,
        title: target.title || sec.title,
        description: sec.description,
        tags: uniq(sec.tags),
        status: "enriched",
      })
      .where(eq(items.id, target.id));
  }

  // Image mode: crop Claude-detected components out of the original image.
  if (!sections.length && s.is_ui && r.components.length) {
    const info = await imageInfo(screenBuf);
    const { scale } = r._detect;
    let pos = 0;
    for (const c of r.components.slice(0, 16)) {
      const x = Math.max(0, Math.min(c.x, r._detect.width)) * scale;
      const y = Math.max(0, Math.min(c.y, r._detect.height)) * scale;
      const w = Math.min(c.w * scale, info.width - x);
      const h = Math.min(c.h * scale, r._detect.croppedHeight - y);
      if (w < 12 || h < 12) continue;
      const buf = await crop(screenBuf, { x, y, w, h }, info);
      if (!buf) continue;
      const pt = screen.scale || 1;
      await createItemFromImage(buf, {
        sourceId: screen.sourceId,
        captureId: screen.captureId,
        parentId: screen.id,
        kind: "component",
        platform: screen.platform === "unknown" ? s.platform : screen.platform,
        fidelity: screen.fidelity,
        scale: pt,
        type: c.type,
        title: c.label,
        bbox: { x: x / pt, y: y / pt, w: w / pt, h: h / pt },
        tokens: { size: { width: Math.round(w / pt), height: Math.round(h / pt) }, detectedBy: "claude" },
        position: pos++,
        status: "enriched",
        pageUrl: screen.pageUrl,
      });
    }
  }
}
