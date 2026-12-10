// Builds the logo and favicons in web/public from brand/logo-source.png:
// the white background outside the outline becomes transparent (highlights inside stay white).
import sharp from "sharp";
import fs from "node:fs";

const src = process.argv[2] ?? "brand/logo-source.png";
const out = "web/public";
const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: w, height: h } = info;
const isBg = (i: number) => data[i * 4] > 235 && data[i * 4 + 1] > 235 && data[i * 4 + 2] > 235;
const seen = new Uint8Array(w * h);
const stack: number[] = [];
for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
while (stack.length) {
  const i = stack.pop()!;
  if (seen[i] || !isBg(i)) continue;
  seen[i] = 1;
  data[i * 4 + 3] = 0;
  const x = i % w, y = (i / w) | 0;
  if (x > 0) stack.push(i - 1);
  if (x < w - 1) stack.push(i + 1);
  if (y > 0) stack.push(i - w);
  if (y < h - 1) stack.push(i + w);
}
// Soften the edge: background-adjacent light pixels fade out instead of a hard white fringe.
for (let i = 0; i < w * h; i++) {
  if (seen[i]) continue;
  const x = i % w, y = (i / w) | 0;
  const nearBg = (x > 0 && seen[i - 1]) || (x < w - 1 && seen[i + 1]) || (y > 0 && seen[i - w]) || (y < h - 1 && seen[i + w]);
  if (nearBg) {
    const lum = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
    data[i * 4 + 3] = Math.max(0, Math.min(255, Math.round((255 - lum) * 2.2)));
  }
}
const clean = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
const trimmed = await sharp(clean).trim({ threshold: 1 }).png().toBuffer();
const square = (size: number, pad = 0) =>
  sharp(trimmed)
    .resize(size - pad * 2, size - pad * 2, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
fs.writeFileSync(`${out}/logo.png`, await square(256));
fs.writeFileSync(`${out}/favicon-32.png`, await square(32));
fs.writeFileSync(`${out}/favicon-16.png`, await square(16));
// iOS home screen icons need an opaque background.
fs.writeFileSync(
  `${out}/apple-touch-icon.png`,
  await sharp(await square(180, 18)).flatten({ background: "#ffffff" }).png().toBuffer(),
);
console.log("wrote logo.png, favicon-16/32.png, apple-touch-icon.png to", out);
