import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { guessCategory, pageStyleTags } from "../src/lib/classify.js";
import { claudeImageSize, dHash, hammingDistance } from "../src/worker/image.js";
import { upgradeUrls } from "../src/worker/import-image.js";
import { detectScale, domainOf, toPixels } from "../src/worker/pipeline.js";

const tokens = (w: number, h: number) => Math.ceil(w / 28) * Math.ceil(h / 28);

describe("claudeImageSize", () => {
  it("keeps images that already fit", () => {
    expect(claudeImageSize(1000, 800)).toEqual({ width: 1000, height: 800 });
  });
  for (const [w, h] of [
    [1440, 3600],
    [3840, 2160],
    [1179, 2556],
    [5000, 300],
  ]) {
    it(`fits ${w}x${h} within the edge and token limits, keeping aspect`, () => {
      const r = claudeImageSize(w, h);
      expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(2576);
      expect(tokens(r.width, r.height)).toBeLessThanOrEqual(4784);
      expect(Math.abs(r.width / r.height - w / h) / (w / h)).toBeLessThan(0.02);
    });
  }
});

describe("detectScale", () => {
  it("detects iPhone @3x and @2x widths", () => {
    expect(detectScale(1179, "ios")).toBe(3);
    expect(detectScale(750, "ios")).toBe(2);
  });
  it("detects common Android densities", () => {
    expect(detectScale(1080, "android")).toBe(2.625);
    expect(detectScale(1440, "android")).toBe(3.5);
  });
  it("falls back to 1 for unknown widths", () => {
    expect(detectScale(1600, "web")).toBe(1);
    expect(detectScale(1179, "android")).toBe(1);
  });
  it("converts point boxes to pixels", () => {
    expect(toPixels({ x: 10, y: 20, w: 30, h: 40 }, 3)).toEqual({ x: 30, y: 60, w: 90, h: 120 });
  });
});

describe("upgradeUrls", () => {
  it("tries Pinterest originals first", () => {
    const r = upgradeUrls("https://i.pinimg.com/236x/ab/cd/ef/abcdef.jpg");
    expect(r[0]).toBe("https://i.pinimg.com/originals/ab/cd/ef/abcdef.jpg");
    expect(r.at(-1)).toBe("https://i.pinimg.com/236x/ab/cd/ef/abcdef.jpg");
  });
  it("strips Dribbble resize parameters", () => {
    const r = upgradeUrls("https://cdn.dribbble.com/userupload/123/file/original-abc.png?resize=400x300&vertical=center");
    expect(r[0]).toBe("https://cdn.dribbble.com/userupload/123/file/original-abc.png");
  });
  it("leaves other URLs alone", () => {
    expect(upgradeUrls("https://example.com/a.png")).toEqual(["https://example.com/a.png"]);
  });
  it("extracts domains without www", () => {
    expect(domainOf("https://www.example.com/x")).toBe("example.com");
  });
});

describe("perceptual hash", () => {
  const img = (color: string, stripe: boolean) =>
    sharp({ create: { width: 200, height: 400, channels: 3, background: color } })
      .composite(stripe ? [{ input: { create: { width: 50, height: 400, channels: 3, background: "#000" } }, top: 0, left: 60 }] : [])
      .png()
      .toBuffer();

  it("matches near-identical images and separates different ones", async () => {
    const a = await dHash(await img("#ffffff", true));
    const a2 = await dHash(await sharp(await img("#ffffff", true)).jpeg({ quality: 70 }).toBuffer());
    const b = await dHash(await img("#ffffff", false));
    expect(hammingDistance(a, a2)).toBeLessThanOrEqual(3);
    expect(hammingDistance(a, b)).toBeGreaterThan(3);
  });
});

describe("guessCategory", () => {
  it("picks the category the words point to", () => {
    expect(guessCategory({ title: "Ledger — payments and invoicing for startups", text: "Send invoices, track expenses and run payroll." })).toBe("Finance");
    expect(guessCategory({ title: "Orbit", description: "Product analytics", text: "funnels retention dashboards for B2B sales teams" })).toBe("Business");
  });
  it("returns null when nothing stands out", () => {
    expect(guessCategory({ title: "Hello", text: "Welcome to our website." })).toBeNull();
  });
});

describe("pageStyleTags", () => {
  it("tags light, minimal pages", () => {
    const tags = pageStyleTags([{ styleTags: ["light"] }, { styleTags: ["light"] }], [{ hex: "#ffffff" }, { hex: "#111111" }]);
    expect(tags).toEqual(expect.arrayContaining(["light", "monochrome", "minimal"]));
  });
  it("tags dark, colourful pages", () => {
    const tags = pageStyleTags(
      [{ styleTags: ["dark", "gradient"] }, { styleTags: ["dark", "gradient"] }, { styleTags: ["light"] }],
      [{ hex: "#ff0055" }, { hex: "#00cc88" }, { hex: "#3355ff" }],
    );
    expect(tags).toEqual(expect.arrayContaining(["dark", "gradient", "colorful"]));
    expect(tags).not.toContain("minimal");
  });
});
