/**
 * Scores every image in a folder with the design classifier, without the database.
 * Use it to tune the prompts in src/taxonomy.ts (DESIGN_TYPE_DEFS, VISUAL_STYLE_DEFS).
 *
 *   pnpm tsx scripts/classify-folder.ts ./some/images
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PLAIN, meanVector, pickStyles, typePriors, zeroShot, type Vec } from "../src/lib/visual-scoring.js";
import { DESIGN_TYPE_DEFS, PLAIN_STYLE_PROMPTS, VISUAL_STYLE_DEFS } from "../src/taxonomy.js";
import { embedImage, embedText } from "../src/worker/embed.js";

const dir = process.argv[2];
if (!dir) throw new Error("Usage: pnpm tsx scripts/classify-folder.ts <folder>");
const embedAll = async (defs: ReadonlyArray<{ slug: string; prompts: readonly string[] }>) => {
  const out: Array<{ value: string; vector: Vec }> = [];
  for (const d of defs) {
    const vs: Vec[] = [];
    for (const p of d.prompts) vs.push(await embedText(p));
    out.push({ value: d.slug, vector: meanVector(vs) });
  }
  return out;
};
const types = await embedAll(DESIGN_TYPE_DEFS);
const styles = await embedAll([...VISUAL_STYLE_DEFS, { slug: PLAIN, prompts: PLAIN_STYLE_PROMPTS }]);
const pct = (x: { value: string; score: number }) => `${x.value} ${Math.round(x.score * 100)}%`;
for (const f of fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp|gif|avif)$/i.test(f)).sort()) {
  const buf = fs.readFileSync(path.join(dir, f));
  const meta = await sharp(buf).metadata();
  const e = await embedImage(buf);
  const t = zeroShot(e, types, typePriors({ width: meta.width, height: meta.height }));
  const s = pickStyles(zeroShot(e, styles));
  console.log(`${f.padEnd(36)} ${t.slice(0, 3).map(pct).join(", ").padEnd(56)} styles: ${s.map((x) => x.value).join(", ") || "-"}`);
}
