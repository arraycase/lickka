/**
 * Sharp recordings straight from Chromium's compositor (CDP screencast): every painted frame
 * arrives as a high-quality JPEG at the page's device-pixel size, with its timestamp. That is
 * much crisper than Playwright's built-in recorder (low-bitrate VP8 at CSS-pixel size).
 *
 * Start/stop it around each interaction: frames go to disk and are encoded into an MP4 with
 * framesToMp4, holding each frame for exactly as long as it was on screen.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { CDPSession, Page } from "playwright";

export interface Frame {
  file: string;
  /** Seconds (epoch) when this frame was painted. */
  t: number;
}

export class Screencast {
  private frames: Frame[] = [];
  private writes: Array<Promise<void>> = [];
  private recording = false;
  private n = 0;

  private constructor(
    private readonly page: Page,
    private readonly cdp: CDPSession,
    private readonly dir: string,
    private readonly maxWidth: number,
  ) {}

  static async attach(page: Page, dir: string, maxWidth = 2880): Promise<Screencast> {
    const cdp = await page.context().newCDPSession(page);
    const sc = new Screencast(page, cdp, dir, maxWidth);
    cdp.on("Page.screencastFrame", (e) => {
      void cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
      if (!sc.recording) return;
      const file = path.join(dir, `f${String(++sc.n).padStart(6, "0")}.jpg`);
      sc.frames.push({ file, t: e.metadata.timestamp ?? Date.now() / 1000 });
      sc.writes.push(fs.writeFile(file, Buffer.from(e.data, "base64")));
    });
    // A navigation can swap the renderer, which ends the screencast: pick it up again.
    page.on("framenavigated", (f) => {
      if (sc.recording && f === page.mainFrame()) void sc.send().catch(() => {});
    });
    return sc;
  }

  private send() {
    const vp = this.page.viewportSize() ?? { width: 1440, height: 900 };
    return this.cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 90,
      everyNthFrame: 1,
      maxWidth: this.maxWidth,
      maxHeight: Math.round((this.maxWidth * vp.height) / vp.width),
    });
  }

  async start() {
    this.frames = [];
    this.writes = [];
    this.recording = true;
    await this.send();
  }

  /** Stops and returns the frames, plus when the clip ended. */
  async stop(): Promise<{ frames: Frame[]; end: number }> {
    const end = Date.now() / 1000;
    this.recording = false;
    await this.cdp.send("Page.stopScreencast").catch(() => {});
    await Promise.all(this.writes);
    return { frames: this.frames, end };
  }

  /** Deletes frame files (after encoding, or for a clip we don't keep). */
  static async discard(frames: Frame[]) {
    await Promise.all(frames.map((f) => fs.rm(f.file, { force: true })));
  }
}
