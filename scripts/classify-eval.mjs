/**
 * Classifier check: renders the pages in test/fixtures/types, uploads them as plain images
 * (no URL, no platform hint) and compares the design type and styles the library gives them
 * with what each page is.
 *
 *   pnpm start            (in another terminal)
 *   node scripts/classify-eval.mjs [http://localhost:8787]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:8787";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../test/fixtures/types");
const CASES = [
  { file: "dashboard.html", type: "dashboard", size: [1440, 900] },
  { file: "mobile-app.html", type: "app-screen", size: [390, 844], scale: 3 },
  { file: "ui-kit.html", type: "ui-kit", size: [1440, 900] },
  { file: "icon-set.html", type: "icon-set", size: [1200, 700] },
  { file: "illustration.html", type: "illustration", size: [1200, 900] },
  { file: "branding.html", type: "branding", size: [1400, 1000] },
  { file: "poster.html", type: "poster", size: [900, 1270] },
  { file: "wireframe.html", type: "wireframe", size: [1440, 900] },
  { file: "typography.html", type: "typography", size: [1400, 1000] },
  { file: "glass-landing.html", type: "website", style: "glassmorphism", size: [1440, 900] },
  { file: "brutalist.html", type: "website", style: "brutalist", size: [1440, 900] },
];

const browser = await chromium.launch();
for (const c of CASES) {
  const page = await browser.newPage({ viewport: { width: c.size[0], height: c.size[1] }, deviceScaleFactor: c.scale ?? 1 });
  await page.goto("file://" + path.join(dir, c.file));
  const png = await page.screenshot();
  await page.close();
  const form = new FormData();
  form.append("files", new Blob([png], { type: "image/png" }), c.file.replace(".html", ".png"));
  form.append("name", `Classifier test: ${c.file.replace(".html", "")}`);
  form.append("platform", "unknown");
  form.append("fidelity", "inspiration");
  const res = await fetch(`${base}/api/uploads`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`upload ${c.file}: HTTP ${res.status}`);
}
await browser.close();

// Wait for the worker to finish enriching + classifying.
for (let i = 0; i < 120; i++) {
  const busy = await fetch(`${base}/api/jobs?status=queued,running`).then((r) => r.json());
  if (!busy.length) break;
  await new Promise((r) => setTimeout(r, 2000));
}

const all = await fetch(`${base}/api/items?kind=screen&platform=unknown&limit=100`).then((r) => r.json());
let typeHits = 0;
let styleHits = 0;
let styleCases = 0;
console.log("\npage                 expected        got (confidence)                styles");
for (const c of CASES) {
  const name = `Classifier test: ${c.file.replace(".html", "")}`;
  const it = all.items.find((x) => x.sourceName === name);
  if (!it) {
    console.log(c.file.padEnd(20), "missing");
    continue;
  }
  const top = it.classification?.scores?.[0];
  const ok = it.designType === c.type;
  typeHits += ok ? 1 : 0;
  if (c.style) {
    styleCases++;
    if (it.styleTags.includes(c.style)) styleHits++;
  }
  const runner = it.classification?.scores?.[1];
  console.log(
    `${ok ? "✓" : "✗"} ${c.file.replace(".html", "").padEnd(18)} ${c.type.padEnd(15)} ${`${it.designType} (${top ? Math.round(top.score * 100) : "?"}%)${runner ? `, then ${runner.value} ${Math.round(runner.score * 100)}%` : ""}`.padEnd(48)} ${it.styleTags.join(", ")}${it.classification?.needsReview ? "  [review]" : ""}`,
  );
}
console.log(`\ndesign type: ${typeHits}/${CASES.length} right · expected style found: ${styleHits}/${styleCases}`);
