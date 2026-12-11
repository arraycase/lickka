/**
 * Video helpers on top of the ffmpeg command-line tool. Recordings come out of the browser as
 * WebM (VP8); we store H.264 MP4 with the index at the front, which plays everywhere (Safari
 * included) and starts before it has fully downloaded. Without ffmpeg, the WebM is kept as is.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { Frame } from "./screencast.js";

const run = promisify(execFile);
// FFMPEG_PATH, else a bundled build if the optional @ffmpeg-installer packages are installed,
// else whatever "ffmpeg" is on the PATH (e.g. winget install Gyan.FFmpeg).
const req = createRequire(import.meta.url);
const bundled = (name: string) => {
  try {
    return (req(name) as { path?: string }).path ?? null;
  } catch {
    return null;
  }
};
const FFMPEG = process.env.FFMPEG_PATH || bundled("@ffmpeg-installer/ffmpeg") || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || bundled("@ffprobe-installer/ffprobe") || "ffprobe";

let available: Promise<boolean> | null = null;
export function hasFfmpeg(): Promise<boolean> {
  available ??= run(FFMPEG, ["-version"]).then(
    () => true,
    () => false,
  );
  return available;
}

export async function tempDir(prefix = "rec-"): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/**
 * Re-encodes (and optionally trims) a video to MP4. `maxWidth` scales big recordings down;
 * `crf` trades size for quality (23 is visually lossless for UI, 28 is small and still sharp).
 */
export async function toMp4(
  input: string,
  output: string,
  opts: { start?: number; end?: number; maxWidth?: number; crf?: number; fps?: number; crop?: { x: number; y: number; w: number; h: number } } = {},
): Promise<void> {
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  if (opts.start != null && opts.start > 0) args.push("-ss", opts.start.toFixed(3));
  if (opts.end != null) args.push("-to", opts.end.toFixed(3));
  args.push("-i", input, "-an");
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  const filters: string[] = [];
  if (opts.crop) {
    const c = opts.crop;
    // Never past the frame's edges, and even sizes for H.264.
    filters.push(`crop='min(${even(c.w)},iw)':'min(${even(c.h)},ih-${even(c.y)})':${even(c.x)}:${even(c.y)}`);
  }
  filters.push(`scale='trunc(min(${opts.maxWidth ?? 1920},iw)/2)*2':-2:flags=lanczos`);
  if (opts.fps) filters.push(`fps=${opts.fps}`);
  args.push(
    "-vf", filters.join(","),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", String(opts.crf ?? 26),
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    output,
  );
  await run(FFMPEG, args, { maxBuffer: 1 << 20 });
}

/**
 * Encodes screencast frames into a 30 fps MP4, holding each frame for as long as it was on
 * screen (the compositor only sends a frame when something repaints).
 */
export async function framesToMp4(frames: Frame[], end: number, output: string, opts: { maxWidth?: number; crf?: number } = {}) {
  if (!frames.length) throw new Error("no frames");
  const q = (f: string) => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;
  const lines: string[] = [];
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : end;
    lines.push(q(f.file), `duration ${Math.max(1 / 60, next - f.t).toFixed(4)}`);
  });
  lines.push(q(frames[frames.length - 1].file)); // the concat demuxer needs the last file twice
  const list = `${output}.txt`;
  await fs.writeFile(list, lines.join("\n"));
  try {
    await run(
      FFMPEG,
      [
        "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", list, "-an",
        "-vf", `fps=30,scale='trunc(min(${opts.maxWidth ?? 2880},iw)/2)*2':-2:flags=lanczos,format=yuv420p`,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", String(opts.crf ?? 20),
        "-movflags", "+faststart",
        output,
      ],
      { maxBuffer: 1 << 20 },
    );
  } finally {
    await fs.rm(list, { force: true });
  }
}

/** One frame as PNG. */
export async function frameAt(input: string, seconds: number): Promise<Buffer> {
  const out = path.join(path.dirname(input), `frame-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
  await run(FFMPEG, ["-y", "-hide_banner", "-loglevel", "error", "-ss", Math.max(0, seconds).toFixed(3), "-i", input, "-frames:v", "1", out]);
  const buf = await fs.readFile(out);
  await fs.rm(out, { force: true });
  return buf;
}

/** Duration in seconds, and the frame size. */
export async function probe(input: string): Promise<{ duration: number; width: number; height: number }> {
  const { stdout } = await run(FFPROBE, [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height:format=duration",
    "-of", "json", input,
  ]);
  const j = JSON.parse(stdout) as { streams?: Array<{ width?: number; height?: number }>; format?: { duration?: string } };
  return {
    duration: Number(j.format?.duration ?? 0) || 0,
    width: j.streams?.[0]?.width ?? 0,
    height: j.streams?.[0]?.height ?? 0,
  };
}
