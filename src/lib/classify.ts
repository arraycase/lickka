/**
 * Rule-based classification used when Claude tagging is off (or before it runs):
 * an app category from the words on a site, and style tags from measured sections.
 */
import type { APP_CATEGORIES } from "../taxonomy.js";

type Category = (typeof APP_CATEGORIES)[number];

/** Keywords per category; each hit scores, the word list order does not matter. */
const KEYWORDS: Array<[Category, RegExp]> = [
  ["AI", /\b(ai|a\.i\.|artificial intelligence|llm|gpt|machine learning|copilot|agents?|prompt|generative|chatbot)\b/g],
  ["Developer Tools", /\b(api|sdk|developers?|software engineer(s|ing)?|coding|pull requests?|repositor(y|ies)|merge|code review|deploy(ment)?s?|git(hub)?|ci\/cd|open[- ]source|cli|devops|infrastructure|database|serverless|observability|logs?|debug(ging)?|code(base)?)\b/g],
  ["Finance", /\b(payments?|invoic(e|es|ing)|banking|bank|card(s)?|spend|expenses?|accounting|payroll|treasury|crypto(?!graph)|invest(ing|ments?)?|loans?|budget(ing)?|tax(es)?|wallet)\b/g],
  ["Crypto & Web3", /\b(crypto|web3|blockchain|nft|defi|ethereum|bitcoin|token(s)?|on-?chain|wallet)\b/g],
  ["Design", /\b(design(ers)?|prototyp(e|ing)|figma|mockups?|ui kit|illustrations?|fonts?|typography|whiteboard|canvas)\b/g],
  ["Productivity", /\b(tasks?|projects?|roadmaps?|issues?|docs|notes?|workspace|calendar|scheduling|to-?dos?|wiki|kanban|workflows?|collaborat(e|ion))\b/g],
  ["Business", /\b(crm|sales|customers?|pipeline|analytics|funnels?|retention|dashboards?|reporting|hr|hiring|recruit(ing)?|b2b|enterprise|revenue|okrs?)\b/g],
  ["Marketing", /\b(marketing|seo|campaigns?|email marketing|newsletters?|landing pages?|ads|advertising|social media|audience|leads?|conversion)\b/g],
  ["Communication", /\b(chat|messag(e|es|ing)|video calls?|meetings?|inbox|email|voice|calls?|team chat|conferenc(e|ing))\b/g],
  ["Education", /\b(learn(ing)?|courses?|students?|teachers?|lessons?|school|classroom|tutor(ing)?|study|quiz(zes)?|language)\b/g],
  ["Health & Fitness", /\b(fitness|workouts?|health(y)?|sleep|meditation|nutrition|habits?|wellness|running|yoga|mindful(ness)?)\b/g],
  ["Medical", /\b(patients?|clinic(al)?|doctors?|telehealth|medical|healthcare|prescriptions?|therapy|care team)\b/g],
  ["Shopping", /\b(shop(ping)?|store|cart|checkout|buy|accessories|products?|deals?|orders?|e-?commerce|marketplace|brands?|collections?)\b/g],
  ["Food & Drink", /\b(food|recipes?|restaurants?|delivery|meals?|cooking|coffee|groceries|menu|dining)\b/g],
  ["Travel & Transportation", /\b(travel|trips?|flights?|hotels?|bookings?|stays?|rides?|maps?|navigation|transit|vacation)\b/g],
  ["Music & Audio", /\b(music|songs?|playlists?|podcasts?|audio|artists?|albums?|listen(ing)?)\b/g],
  ["Photo & Video", /\b(photos?|videos?|editing|camera|filters?|footage|streaming|record(ing)?)\b/g],
  ["Entertainment", /\b(movies?|shows?|watch|tv|series|stream(ing)?|entertainment|fans?)\b/g],
  ["Social", /\b(friends?|followers?|community|profiles?|feed|posts?|share|social)\b/g],
  ["News", /\b(news|headlines?|journalism|articles?|breaking|newsroom)\b/g],
  ["Real Estate", /\b(real estate|homes?|apartments?|rent(al)?s?|propert(y|ies)|mortgage|listings?)\b/g],
  ["Games", /\b(games?|gaming|players?|levels?|multiplayer|esports)\b/g],
  ["Sports", /\b(sports?|teams?|scores?|leagues?|matches|fantasy|betting)\b/g],
  ["Lifestyle", /\b(lifestyle|dating|fashion|beauty|home|parenting|pets?|journal(ing)?)\b/g],
  ["Utilities", /\b(utility|vpn|password manager|backup|files?|storage|scanner|converter|calculator|weather)\b/g],
];

/**
 * Best-guess category from a site's title, description and landing-page text.
 * Title/description words count three times. Returns null when nothing stands out.
 */
export function guessCategory(parts: { title?: string | null; description?: string | null; text?: string | null }): Category | null {
  const head = `${parts.title ?? ""} ${parts.description ?? ""}`.toLowerCase();
  const body = (parts.text ?? "").toLowerCase().slice(0, 6000);
  const scores = KEYWORDS.map(([cat, re]) => {
    const h = head.match(re)?.length ?? 0;
    const b = body.match(re)?.length ?? 0;
    // Body words are capped so one word repeated in a demo (say "enterprise") cannot outvote the site's own pitch.
    return { cat, score: h * 3 + Math.min(b, 8) };
  }).sort((a, b) => b.score - a.score);
  const [first, second] = scores;
  if (!first || first.score < 3) return null;
  // Too close to call between two generic buckets: prefer the more specific one only when clearly ahead.
  if (second && first.score < second.score * 1.15 && first.score < 6) return null;
  return first.cat;
}

/** Page-level style tags from its sections' measured backgrounds. */
export function pageStyleTags(sections: Array<{ styleTags: string[] }>, palette: Array<{ hex: string; share?: number }>): string[] {
  const out = new Set<string>();
  const n = sections.length || 1;
  const count = (t: string) => sections.filter((s) => s.styleTags.includes(t)).length;
  out.add(count("dark") > n / 2 ? "dark" : "light");
  if (count("gradient") >= 2) out.add("gradient");
  if (count("photographic") >= 2) out.add("photographic");
  const saturated = palette.filter((c) => saturation(c.hex) > 0.45).length;
  if (saturated >= 3) out.add("colorful");
  else if (saturated === 0) out.add("monochrome");
  if (sections.length && count("dark") === 0 && saturated <= 1) out.add("minimal");
  return [...out];
}

/**
 * Colour styles of any image from its palette: dark or light, colourful or monochrome.
 * Works for uploads and imports, which have no measured sections.
 */
export function paletteStyleTags(palette: Array<{ hex: string; share?: number }>): string[] {
  if (!palette.length) return [];
  const total = palette.reduce((n, c) => n + (c.share ?? 1), 0) || 1;
  const lum = palette.reduce((n, c) => n + luminance(c.hex) * (c.share ?? 1), 0) / total;
  const out = [lum < 0.35 ? "dark" : "light"];
  const vivid = palette.filter((c) => saturation(c.hex) > 0.45 && luminance(c.hex) > 0.12);
  const vividShare = vivid.reduce((n, c) => n + (c.share ?? 1), 0) / total;
  if (vivid.length >= 3 || vividShare > 0.35) out.push("colorful");
  else if (vivid.length === 0) out.push("monochrome");
  return out;
}

function luminance(hex: string): number {
  const m = hex.replace("#", "").match(/.{2}/g);
  if (!m) return 1;
  const [r, g, b] = m.map((x) => parseInt(x, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function saturation(hex: string): number {
  const m = hex.replace("#", "").match(/.{2}/g);
  if (!m) return 0;
  const [r, g, b] = m.map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  return (max - min) / max;
}
