import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { guessCategory, pageStyleTags, paletteStyleTags } from "../src/lib/classify.js";
import { PLAIN, blend, exampleVotes, isUnsure, pickStyles, typePriors, zeroShot } from "../src/lib/visual-scoring.js";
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

describe("paletteStyleTags", () => {
  it("tells dark from light and colourful from monochrome", () => {
    expect(paletteStyleTags([{ hex: "#0b0b0f", share: 0.8 }, { hex: "#ffffff", share: 0.2 }])).toEqual(["dark", "monochrome"]);
    expect(paletteStyleTags([{ hex: "#ffffff", share: 0.5 }, { hex: "#ff2266", share: 0.2 }, { hex: "#22cc88", share: 0.15 }, { hex: "#3355ff", share: 0.15 }])).toEqual(["light", "colorful"]);
  });
});

describe("design type scoring", () => {
  const v = (...xs: number[]) => xs;
  const labels = [
    { value: "app-screen", vector: v(1, 0, 0) },
    { value: "website", vector: v(0, 1, 0) },
    { value: "illustration", vector: v(0, 0, 1) },
  ];
  it("picks the closest label with a confident score", () => {
    const s = zeroShot(v(0.31, 0.28, 0.27), labels);
    expect(s[0].value).toBe("app-screen");
    expect(s[0].score).toBeGreaterThan(0.9);
  });
  it("limits captured web pages to websites and web apps", () => {
    const pr = typePriors({ pageUrl: "https://x.dev/", width: 1440, height: 5000 });
    expect(zeroShot(v(0.32, 0.27, 0.27), labels, pr).map((s) => s.value)).toEqual(["website"]);
  });
  it("leans phone-shaped uploads towards app screens", () => {
    const pr = typePriors({ platform: "unknown", width: 1170, height: 2532 });
    expect(pr.bias["app-screen"]).toBeGreaterThan(0);
    expect(zeroShot(v(0.29, 0.30, 0.2), labels, pr)[0].value).toBe("app-screen");
  });
  it("lets close labelled examples outvote zero-shot", () => {
    const zs = [{ value: "website", score: 0.55 }, { value: "dashboard", score: 0.45 }];
    const ex = exampleVotes([{ similarity: 0.95, values: ["dashboard"] }, { similarity: 0.93, values: ["dashboard"] }, { similarity: 0.5, values: ["website"] }]);
    expect(ex.used).toBe(2);
    expect(blend(zs, ex.votes, ex.weight)[0].value).toBe("dashboard");
  });
  it("ignores examples that only vaguely look alike", () => {
    expect(exampleVotes([{ similarity: 0.6, values: ["photo"] }]).weight).toBe(0);
  });
  it("flags unsure results for review", () => {
    expect(isUnsure([{ value: "a", score: 0.45 }, { value: "b", score: 0.4 }])).toBe(true);
    expect(isUnsure([{ value: "a", score: 0.8 }, { value: "b", score: 0.1 }])).toBe(false);
  });
  it("keeps styles that clearly beat an ordinary design, and none otherwise", () => {
    const peaked = [{ value: "minimal", score: 0.5 }, { value: "corporate", score: 0.33 }, { value: PLAIN, score: 0.12 }, { value: "bold", score: 0.05 }];
    expect(pickStyles(peaked).map((s) => s.value)).toEqual(["minimal", "corporate"]);
    const ordinary = [{ value: PLAIN, score: 0.4 }, { value: "minimal", score: 0.3 }, { value: "corporate", score: 0.2 }, { value: "bold", score: 0.1 }];
    expect(pickStyles(ordinary)).toEqual([]);
  });
});
