import sharp from "sharp";
import { config } from "../config.js";

/**
 * Local CLIP embeddings (image + text in the same 512-d space) via transformers.js.
 * Free, runs on CPU; the model (~150 MB) downloads on first use into MODEL_CACHE_DIR.
 */

type Models = {
  processor: any;
  vision: any;
  tokenizer: any;
  text: any;
  RawImage: any;
};

let modelsPromise: Promise<Models> | null = null;

export function embeddingsEnabled() {
  return config.embeddings.mode === "clip";
}

async function load(): Promise<Models> {
  const t = await import("@huggingface/transformers");
  t.env.cacheDir = config.embeddings.cacheDir;
  const id = config.embeddings.model;
  const [processor, vision, tokenizer, text] = await Promise.all([
    t.AutoProcessor.from_pretrained(id),
    t.CLIPVisionModelWithProjection.from_pretrained(id, { dtype: "q8" }),
    t.AutoTokenizer.from_pretrained(id),
    t.CLIPTextModelWithProjection.from_pretrained(id, { dtype: "q8" }),
  ]);
  return { processor, vision, tokenizer, text, RawImage: t.RawImage };
}

function models() {
  modelsPromise ??= load().catch((e) => {
    modelsPromise = null;
    throw e;
  });
  return modelsPromise;
}

const normalise = (v: number[]) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};

/** Embeds the top part of an image (UI screens are read top-down), letterboxed to a square. */
export async function embedImage(buf: Buffer): Promise<number[]> {
  const m = await models();
  const meta = await sharp(buf, { limitInputPixels: 400_000_000 }).metadata();
  const w = meta.width ?? 1;
  const h = Math.min(meta.height ?? 1, w * 2);
  const { data, info } = await sharp(buf, { limitInputPixels: 400_000_000 })
    .extract({ left: 0, top: 0, width: w, height: h })
    .resize(224, 224, { fit: "contain", background: { r: 255, g: 255, b: 255 } })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const image = new m.RawImage(new Uint8ClampedArray(data), info.width, info.height, 3);
  const { image_embeds } = await m.vision(await m.processor(image));
  return normalise(Array.from(image_embeds.data as Float32Array));
}

export async function embedText(text: string): Promise<number[]> {
  const m = await models();
  const inputs = m.tokenizer([text], { padding: true, truncation: true });
  const { text_embeds } = await m.text(inputs);
  return normalise(Array.from(text_embeds.data as Float32Array));
}

/** For search: never throws, returns null when embeddings are off or unavailable. */
export async function tryEmbedText(text: string): Promise<number[] | null> {
  if (!embeddingsEnabled() || !text.trim()) return null;
  try {
    return await embedText(text);
  } catch (e) {
    console.warn("[embed] text embedding unavailable:", (e as Error).message);
    return null;
  }
}
