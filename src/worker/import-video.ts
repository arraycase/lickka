/**
 * Video files as references (uploads, and video links): stored as H.264 MP4 when ffmpeg is
 * available, with a poster frame that stands in for the video in grids, search and similarity.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { items } from "../db/schema.js";
import { newId } from "../lib/ids.js";
import { refreshSearchText } from "../queries.js";
import { getStorage } from "../storage/index.js";
import { classifyDesign } from "./classify-design.js";
import { embeddingsEnabled, embedImage } from "./embed.js";
import { createItemFromImage, type ItemFields } from "./pipeline.js";
import { frameAt, hasFfmpeg, probe, tempDir, toMp4 } from "./video.js";

const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

export async function createVideoItem(
  body: Buffer,
  ext: string,
  fields: Omit<ItemFields, "kind" | "videoKey" | "duration">,
): Promise<string> {
  if (!(await hasFfmpeg())) throw new Error("Video uploads need ffmpeg on the machine that runs the worker (brew install ffmpeg / apt install ffmpeg)");
  const dir = await tempDir("vid-");
  try {
    const input = path.join(dir, `in.${ext}`);
    await fs.writeFile(input, body);
    const output = path.join(dir, "out.mp4");
    // Re-encode: any codec in, H.264 out (plays everywhere), at most 1920 wide, no audio.
    await toMp4(input, output, { maxWidth: 1920, crf: 24 });
    const { duration } = await probe(output);
    // A frame a little way in: first frames are often black or a fade.
    const poster = await frameAt(output, Math.min(1, duration * 0.1));
    const videoKey = `videos/${newId("vid")}.mp4`;
    await getStorage().put(videoKey, await fs.readFile(output), TYPES.mp4);
    const id = await createItemFromImage(poster, { ...fields, kind: "video", type: fields.type ?? "upload", videoKey, duration, status: "enriched" });
    const db = await getDb();
    if (embeddingsEnabled()) {
      const embedding = await embedImage(poster).catch(() => null);
      if (embedding) await db.update(items).set({ embedding }).where(eq(items.id, id));
      await classifyDesign(id).catch((e) => console.warn("[classify] video", id, (e as Error).message));
    }
    await refreshSearchText(id);
    return id;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export const isVideoKey = (key: string) => /\.(mp4|m4v|mov|webm)$/i.test(key);
