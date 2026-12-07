/**
 * A person's design type / style labels. Kept apart from the classifier so the API can
 * save labels without loading CLIP (the cloud function has no model).
 */
import { eq } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { items, type Classification } from "./db/schema.js";
import { enqueue } from "./jobs.js";
import { refreshSearchText } from "./queries.js";
import { DESIGN_TYPES, STYLE_TAGS, VISUAL_STYLE_DEFS } from "./taxonomy.js";

const VISUAL_STYLES = new Set<string>(VISUAL_STYLE_DEFS.map((s) => s.slug));

export interface Correction {
  designType?: string | null;
  styles?: string[];
  /** Accept the current type and styles as right (turns them into examples). */
  confirm?: boolean;
}

/** A person's label. It is kept for good and teaches the classifier about similar items. */
export async function correctDesign(itemId: string, c: Correction) {
  const db = await getDb();
  const [it] = await db.select().from(items).where(eq(items.id, itemId));
  if (!it) throw new Error("not found");
  if (c.designType && !(DESIGN_TYPES as readonly string[]).includes(c.designType)) throw new Error("unknown design type");
  const prev: Classification = it.classification ?? {
    from: "user",
    stylesFrom: "user",
    scores: [],
    styles: [],
    measured: [],
    needsReview: false,
    examples: 0,
    at: new Date().toISOString(),
  };
  const next: Classification = { ...prev, needsReview: false, at: new Date().toISOString() };
  let designType = it.designType;
  let styleTags = it.styleTags;
  if (c.designType !== undefined || c.confirm) {
    next.from = "user";
    if (c.designType !== undefined) designType = c.designType;
  }
  if (c.styles || c.confirm) {
    next.stylesFrom = "user";
    if (c.styles) {
      const allowed = new Set<string>(STYLE_TAGS);
      const chosen = c.styles.filter((s) => allowed.has(s));
      // Visual styles come from the person; other tags (measured colours etc.) stay.
      styleTags = [...new Set([...it.styleTags.filter((t) => !VISUAL_STYLES.has(t)), ...chosen])];
      next.styles = chosen.filter((s) => VISUAL_STYLES.has(s)).map((value) => ({ value, score: 1 }));
    }
  }
  await db.update(items).set({ classification: next, designType, styleTags }).where(eq(items.id, itemId));
  await refreshSearchText(itemId);
  // Let similar, automatically labelled items learn from this.
  if (it.embedding?.length) await enqueue("classify", { near: itemId });
  return { designType, styleTags, classification: next };
}

