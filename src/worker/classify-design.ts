/**
 * Free design classification: what an image is (app screen, website, illustration, UI kit…)
 * and its visual style (minimal, glassmorphism, brutalist…), from the local CLIP model the
 * library already runs for search. No API calls.
 *
 * Your corrections are training data: an item you label (or confirm) becomes an example,
 * and items that look like it follow your label from then on.
 */
import { and, eq, isNotNull, ne, sql, inArray } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { items, type Classification, type Item } from "../db/schema.js";
import { paletteStyleTags } from "../lib/classify.js";
import {
  blend,
  exampleVotes,
  isUnsure,
  MIN_SIMILARITY,
  PLAIN,
  meanVector,
  pickStyles,
  typePriors,
  zeroShot,
  type Example,
  type Scored,
  type Vec,
} from "../lib/visual-scoring.js";
import { refreshSearchText, vectorLiteral } from "../queries.js";
import { DESIGN_TYPE_DEFS, PLAIN_STYLE_PROMPTS, VISUAL_STYLE_DEFS } from "../taxonomy.js";
import { embedText, embeddingsEnabled } from "./embed.js";

const VISUAL_STYLES = new Set<string>(VISUAL_STYLE_DEFS.map((s) => s.slug));
const MEASURED_STYLES = new Set(["dark", "light", "colorful", "monochrome"]);

/* ------------------------------------------------------------ prompts */

type Labels = { types: Array<{ value: string; vector: Vec }>; styles: Array<{ value: string; vector: Vec }> };
let labelsPromise: Promise<Labels> | null = null;

/** Text embeddings of every prompt, computed once per process (a second or two). */
function labels(): Promise<Labels> {
  labelsPromise ??= (async () => {
    const embedAll = async (defs: ReadonlyArray<{ slug: string; prompts: readonly string[] }>) => {
      const out: Array<{ value: string; vector: Vec }> = [];
      for (const d of defs) {
        const vs: Vec[] = [];
        for (const p of d.prompts) vs.push(await embedText(p));
        out.push({ value: d.slug, vector: meanVector(vs) });
      }
      return out;
    };
    return {
      types: await embedAll(DESIGN_TYPE_DEFS),
      styles: await embedAll([...VISUAL_STYLE_DEFS, { slug: PLAIN, prompts: PLAIN_STYLE_PROMPTS }]),
    };
  })().catch((e) => {
    labelsPromise = null;
    throw e;
  });
  return labelsPromise;
}

/* ------------------------------------------------------------ examples */

/** Your labelled items that look most like this one. */
async function examplesFor(it: Item, field: "type" | "styles"): Promise<Example[]> {
  if (!it.embedding?.length) return [];
  const db = await getDb();
  const vec = sql`${vectorLiteral(it.embedding)}::vector`;
  const labelled =
    field === "type"
      ? sql`${items.classification}->>'from' = 'user' AND ${items.designType} IS NOT NULL`
      : sql`${items.classification}->>'stylesFrom' = 'user'`;
  const rows = await db
    .select({ designType: items.designType, styleTags: items.styleTags, distance: sql<number>`${items.embedding} <=> ${vec}` })
    .from(items)
    .where(and(ne(items.id, it.id), inArray(items.kind, ["screen", "video"]), isNotNull(items.embedding), labelled))
    .orderBy(sql`${items.embedding} <=> ${vec}`)
    .limit(9);
  return rows.map((r) => ({
    similarity: 1 - Number(r.distance),
    values: field === "type" ? [r.designType!] : r.styleTags.filter((t) => VISUAL_STYLES.has(t)),
  }));
}

/* ------------------------------------------------------------ classify */

/** Type and styles for one screen or image. Never overwrites what a person set. */
export async function classifyDesign(itemId: string): Promise<Classification | null> {
  const db = await getDb();
  const [it] = await db.select().from(items).where(eq(items.id, itemId));
  if (!it || (it.kind !== "screen" && it.kind !== "video")) return null;
  const prev = it.classification;
  const typeLocked = prev?.from === "user" || prev?.from === "claude";
  const stylesLocked = prev?.stylesFrom === "user";
  const priors = typePriors({ platform: it.platform, pageUrl: it.pageUrl, width: it.width, height: it.height });

  let scores: Scored[] = [];
  let styles: Scored[] = [];
  let examples = 0;
  let from: Classification["from"] = "rules";

  if (embeddingsEnabled() && it.embedding?.length) {
    const l = await labels();
    const zsTypes = zeroShot(it.embedding, l.types, priors);
    const typeVotes = exampleVotes(await examplesFor(it, "type"));
    // Votes only count for types this item can be (a captured page stays a website or web app).
    const votes = priors.allowed
      ? Object.fromEntries(Object.entries(typeVotes.votes).filter(([k]) => priors.allowed!.includes(k)))
      : typeVotes.votes;
    scores = blend(zsTypes, votes, Object.keys(votes).length ? typeVotes.weight : 0);
    const styleVotes = exampleVotes(await examplesFor(it, "styles"));
    styles = pickStyles(zeroShot(it.embedding, l.styles), styleVotes.votes, styleVotes.weight);
    examples = typeVotes.used + styleVotes.used;
    from = "clip";
  } else {
    // No CLIP: only what the facts say.
    const guess = priors.allowed?.[0] ?? (it.platform === "ios" || it.platform === "android" ? "app-screen" : null);
    if (guess) scores = [{ value: guess, score: 1 }];
  }

  const measured = it.pageUrl ? [] : paletteStyleTags(it.colors ?? []);
  const round = (s: Scored[]) => s.slice(0, 4).map((x) => ({ value: x.value, score: Number(x.score.toFixed(3)) }));
  const result: Classification = {
    from: typeLocked ? prev!.from : from,
    stylesFrom: stylesLocked ? "user" : prev?.stylesFrom === "claude" ? "claude" : "clip",
    scores: round(scores),
    styles: stylesLocked ? prev!.styles : styles,
    measured,
    needsReview: typeLocked ? false : from === "clip" ? isUnsure(scores) : !scores.length,
    examples,
    at: new Date().toISOString(),
  };

  // Style tags = what was there (Claude's, the page's measured ones) minus our previous
  // automatic picks, plus the new picks and measured colours.
  let styleTags = it.styleTags;
  if (!stylesLocked) {
    const prevAuto = new Set([...(prev?.styles ?? []).map((s) => s.value), ...(prev?.measured ?? [])]);
    const keep = it.styleTags.filter((t) => !prevAuto.has(t) && !(measured.length && MEASURED_STYLES.has(t)));
    styleTags = [...new Set([...keep, ...measured, ...styles.map((s) => s.value)])];
  }

  await db
    .update(items)
    .set({
      classification: result,
      designType: typeLocked ? it.designType : (scores[0]?.value ?? null),
      styleTags,
    })
    .where(eq(items.id, it.id));
  await refreshSearchText(it.id);
  return result;
}

/**
 * Re-runs the classifier: around one item (after a correction) or over the whole library
 * (after changing prompts or adding many labels). Items people labelled are left alone.
 */
export async function reclassify(opts: { near?: string; all?: boolean; missing?: boolean; limit?: number }) {
  const db = await getDb();
  let ids: string[] = [];
  if (opts.near) {
    const [base] = await db.select().from(items).where(eq(items.id, opts.near));
    if (!base?.embedding?.length) return { classified: 0 };
    const vec = sql`${vectorLiteral(base.embedding)}::vector`;
    const rows = await db
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          ne(items.id, base.id),
          inArray(items.kind, ["screen", "video"]),
          isNotNull(items.embedding),
          sql`coalesce(${items.classification}->>'from', '') <> 'user'`,
          sql`1 - (${items.embedding} <=> ${vec}) >= ${MIN_SIMILARITY}`,
        ),
      )
      .orderBy(sql`${items.embedding} <=> ${vec}`)
      .limit(opts.limit ?? 60);
    ids = rows.map((r) => r.id);
  } else {
    const rows = await db
      .select({ id: items.id })
      .from(items)
      .where(and(inArray(items.kind, ["screen", "video"]), opts.missing ? sql`${items.classification} IS NULL AND ${items.status} <> 'pending'` : sql`TRUE`));
    ids = rows.map((r) => r.id);
  }
  let changed = 0;
  for (const id of ids) {
    const [before] = await db.select({ t: items.designType }).from(items).where(eq(items.id, id));
    await classifyDesign(id);
    const [after] = await db.select({ t: items.designType }).from(items).where(eq(items.id, id));
    if (before?.t !== after?.t) changed++;
  }
  return { classified: ids.length, changed };
}
