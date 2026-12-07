/**
 * The maths of the free design classifier, kept pure so it can be tested without models.
 *
 * 1. Zero-shot: an image's CLIP embedding is compared with text prompts per design type
 *    ("a screenshot of a mobile app user interface"…); a softmax over the similarities
 *    gives probabilities.
 * 2. Priors: what we know without looking (a captured web page is a website or a web app,
 *    a tall 9:19.5 image is probably a phone screen) shifts those probabilities.
 * 3. Your examples: items you labelled vote by visual similarity, and the more close
 *    examples there are, the more their vote counts.
 */

export type Vec = number[];
export type Scored = { value: string; score: number };

/** CLIP's learned temperature: similarities are multiplied by 100 before the softmax. */
const LOGIT_SCALE = 100;

export function dot(a: Vec, b: Vec): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function normalise(v: Vec): Vec {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

/** Average of several prompt embeddings (prompt ensembling), renormalised. */
export function meanVector(vs: Vec[]): Vec {
  const out = new Array(vs[0].length).fill(0);
  for (const v of vs) for (let i = 0; i < v.length; i++) out[i] += v[i] / vs.length;
  return normalise(out);
}

export function softmax(logits: number[]): number[] {
  const max = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

export interface TypeContext {
  platform?: string | null;
  /** Set for pages captured from a URL. */
  pageUrl?: string | null;
  width?: number | null;
  height?: number | null;
}

/**
 * Which design types are possible, and log-odds nudges, from facts we already know.
 * A captured web page can only be a website or a web app; a phone-shaped upload leans
 * towards an app screen.
 */
export function typePriors(ctx: TypeContext): { allowed: string[] | null; bias: Record<string, number> } {
  const bias: Record<string, number> = {};
  if (ctx.pageUrl) return { allowed: ["website", "dashboard"], bias: { website: 1 } };
  if (ctx.platform === "ios" || ctx.platform === "android") {
    bias["app-screen"] = 2;
    bias["ui-kit"] = 0.5;
  }
  const w = ctx.width ?? 0;
  const h = ctx.height ?? 0;
  if (w && h) {
    const ratio = h / w;
    if (ratio >= 1.8 && ratio <= 2.4 && w <= 1600) bias["app-screen"] = (bias["app-screen"] ?? 0) + 1.5;
    // Very tall images are full-page website captures or long scrolls.
    if (ratio > 2.6) bias.website = (bias.website ?? 0) + 1;
  }
  return { allowed: null, bias };
}

/** Zero-shot probabilities over labels, with optional priors. Sorted best first. */
export function zeroShot(
  image: Vec,
  labels: Array<{ value: string; vector: Vec }>,
  priors: { allowed: string[] | null; bias: Record<string, number> } = { allowed: null, bias: {} },
): Scored[] {
  const usable = priors.allowed ? labels.filter((l) => priors.allowed!.includes(l.value)) : labels;
  const logits = usable.map((l) => dot(image, l.vector) * LOGIT_SCALE + (priors.bias[l.value] ?? 0));
  const p = softmax(logits);
  return usable.map((l, i) => ({ value: l.value, score: p[i] })).sort((a, b) => b.score - a.score);
}

export interface Example {
  similarity: number;
  values: string[];
}

/**
 * Examples less similar than this do not vote. CLIP puts any two UI screenshots at about
 * 0.65–0.75, and a lookalike (same layout, other colours and words) at about 0.78+.
 */
export const MIN_SIMILARITY = 0.76;

/**
 * Votes of your labelled examples, weighted by how alike they look, plus how much to trust
 * them (0..0.8): more and closer examples mean more weight.
 */
export function exampleVotes(examples: Example[]): { votes: Record<string, number>; weight: number; used: number } {
  const close = examples.filter((e) => e.similarity >= MIN_SIMILARITY);
  if (!close.length) return { votes: {}, weight: 0, used: 0 };
  const votes: Record<string, number> = {};
  let total = 0;
  for (const e of close) {
    // Sharpen: an example at 0.95 counts far more than one at 0.75.
    const w = Math.pow((e.similarity - MIN_SIMILARITY) / (1 - MIN_SIMILARITY), 2) + 0.05;
    total += w;
    for (const v of e.values) votes[v] = (votes[v] ?? 0) + w;
  }
  for (const k of Object.keys(votes)) votes[k] /= total;
  const best = Math.max(...close.map((e) => e.similarity));
  const weight = Math.min(0.8, (close.length / (close.length + 3)) * (0.5 + (best - MIN_SIMILARITY) / (1 - MIN_SIMILARITY) / 2) * 1.6);
  return { votes, weight, used: close.length };
}

/** Blends zero-shot probabilities with example votes. Sorted best first. */
export function blend(zs: Scored[], votes: Record<string, number>, weight: number): Scored[] {
  if (!weight) return zs;
  const values = new Set([...zs.map((s) => s.value), ...Object.keys(votes)]);
  const zsMap = Object.fromEntries(zs.map((s) => [s.value, s.score]));
  return [...values]
    .map((v) => ({ value: v, score: (1 - weight) * (zsMap[v] ?? 0) + weight * (votes[v] ?? 0) }))
    .sort((a, b) => b.score - a.score);
}

/** Unsure: the winner is weak or a close second exists. */
export function isUnsure(scores: Scored[]): boolean {
  const [a, b] = scores;
  if (!a) return true;
  return a.score < 0.5 || (b !== undefined && a.score - b.score < 0.15);
}

/** Label used for the "ordinary design" anchor in style scoring. */
export const PLAIN = "__plain";

/**
 * Visual styles are multi-label. The style softmax includes a "plain, ordinary design"
 * anchor: a style is kept only when it beats the anchor clearly, and runner-ups only when
 * close to the best style. At most three. Example votes (fraction of close examples with that
 * style) can add or remove styles.
 */
export function pickStyles(zs: Scored[], votes: Record<string, number> = {}, weight = 0): Scored[] {
  const plain = zs.find((s) => s.value === PLAIN)?.score ?? 0;
  const styles = zs.filter((s) => s.value !== PLAIN);
  if (!styles.length) return [];
  const top = styles[0].score;
  const combined = styles.map((s) => {
    // 1 when the style is the best and beats "plain" by 1.5×, sliding to 0 below that.
    const beatsPlain = plain ? Math.min(1, Math.max(0, (s.score / plain - 1) / 0.5)) : 1;
    const zsScore = top > 0 ? (s.score / top) * beatsPlain : 0;
    return { value: s.value, score: (1 - weight) * zsScore + weight * (votes[s.value] ?? 0) };
  });
  return combined
    .filter((s) => s.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => ({ value: s.value, score: Number(s.score.toFixed(3)) }));
}
