import os from "node:os";
import { config } from "../config.js";
import { getDb } from "../db/client.js";
import { flowSteps, type Job } from "../db/schema.js";
import {
  claimNext,
  onJobQueued,
  completeJob,
  enqueue,
  failJob,
  recoverStaleJobs,
  setProgress,
  type CaptureWebsitePayload,
  type ClassifyPayload,
  type EnrichPayload,
  type ImportImagePayload,
  type ProcessUploadPayload,
  type RecordWebsitePayload,
} from "../jobs.js";
import { getStorage } from "../storage/index.js";
import { closeBrowser } from "./browser.js";
import { captureWebsite } from "./capture-website.js";
import { reclassify } from "./classify-design.js";
import { recordWebsite } from "./record-website.js";
import { enrichItem } from "./enrich.js";
import { importImage } from "./import-image.js";
import { createVideoItem, isVideoKey } from "./import-video.js";
import { createItemFromImage, detectScale, findDuplicate } from "./pipeline.js";
import { imageInfo, isAnimated } from "./image.js";

export async function runJob(job: Job): Promise<Record<string, unknown>> {
  const progress = (msg: string) => setProgress(job.id, msg);
  switch (job.type) {
    case "capture_website":
      return { ...(await captureWebsite(job.payload as unknown as CaptureWebsitePayload, progress)) };
    case "record_website":
      return { ...(await recordWebsite(job.payload as unknown as RecordWebsitePayload, progress)) };
    case "import_image":
      return { ...(await importImage(job.payload as unknown as ImportImagePayload, progress)) };
    case "process_upload":
      return processUpload(job.payload as unknown as ProcessUploadPayload);
    case "enrich":
      return { ...(await enrichItem((job.payload as unknown as EnrichPayload).itemId, progress)) };
    case "classify":
      return { ...(await reclassify(job.payload as unknown as ClassifyPayload)) };
    default:
      throw new Error(`Unknown job type ${job.type}`);
  }
}

/** Joins a file that was uploaded in parts, then removes the parts. */
async function joinParts(p: ProcessUploadPayload): Promise<Buffer> {
  const storage = getStorage();
  const keys = Array.from({ length: p.parts! }, (_, i) => `uploads/parts/${p.upload}/${i}`);
  const chunks: Buffer[] = [];
  for (const key of keys) {
    const part = await storage.get(key);
    if (!part) throw new Error(`Upload part not found: ${key}`);
    chunks.push(part.body);
  }
  const body = Buffer.concat(chunks);
  await Promise.all(keys.map((k) => storage.delete(k).catch(() => {})));
  return body;
}

async function processUpload(p: ProcessUploadPayload) {
  const storage = getStorage();
  const file = p.upload && p.parts ? { body: await joinParts(p) } : await storage.get(p.key);
  if (!file) throw new Error("Uploaded file not found: " + p.key);
  const remove = () => storage.delete(p.key).catch(() => {});
  const addToFlow = async (itemId: string) => {
    if (!p.flowId) return;
    const db = await getDb();
    await db.insert(flowSteps).values({ flowId: p.flowId, itemId, position: p.position ?? 0 }).onConflictDoNothing();
  };
  // Videos, and animated GIFs (UI animations are often shared as GIFs), become video items.
  const ext = p.key.split(".").pop()!.toLowerCase();
  if (isVideoKey(p.key) || (ext === "gif" && (await isAnimated(file.body)))) {
    const id = await createVideoItem(file.body, ext, {
      sourceId: p.sourceId,
      platform: p.platform,
      fidelity: p.fidelity,
      type: p.videoType ?? "upload",
      title: p.title ?? p.filename.replace(/\.[a-z0-9]+$/i, ""),
      pageUrl: p.pageUrl,
    });
    await remove();
    await addToFlow(id);
    return { itemId: id };
  }
  const dup = await findDuplicate(file.body);
  if (dup) {
    await remove();
    await addToFlow(dup);
    return { duplicateOf: dup };
  }
  const info = await imageInfo(file.body);
  const id = await createItemFromImage(file.body, {
    sourceId: p.sourceId,
    kind: "screen",
    platform: p.platform,
    fidelity: p.fidelity,
    scale: p.fidelity === "real-device" ? detectScale(info.width, p.platform) : 1,
    title: p.title ?? p.filename.replace(/\.[a-z0-9]+$/i, ""),
    pageUrl: p.pageUrl,
    status: "pending",
  });
  await remove();
  await addToFlow(id);
  await enqueue("enrich", { itemId: id });
  return { itemId: id };
}

/** Non-retryable errors (bad input) fail immediately. */
function isPermanent(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /HTTP 4\d\d|No large images|declined|not found|Unknown job type|ERR_NAME_NOT_RESOLVED/i.test(m);
}

/**
 * Polls the jobs table and runs jobs. Several workers (on several machines) can run at once.
 * Returns a stop function.
 */
export function startWorker(opts: { concurrency?: number; pollMs?: number; log?: boolean } = {}) {
  const workerId = `${os.hostname()}-${process.pid}`;
  const concurrency = opts.concurrency ?? config.worker.concurrency;
  const pollMs = opts.pollMs ?? config.worker.pollMs;
  const { idleAfterMs, idleMaxMs } = config.worker;
  let stopped = false;
  const running = new Set<Promise<void>>();

  /* ---- Idle back-off.
   * Busy, or within idleAfterMs of the last job: every slot checks every pollMs.
   * Idle: only slot 0 checks, and the gap grows with idle time (half of it) up to idleMaxMs,
   * so the database can sleep. Finding a job wakes every slot at once. */
  let busy = 0;
  let lastWorkAt = Date.now();
  let announcedIdle = false;
  const sleepers = new Set<() => void>();
  const wakeAll = () => [...sleepers].forEach((w) => w());
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => (clearTimeout(t), sleepers.delete(done), resolve());
      const t = setTimeout(done, ms);
      sleepers.add(done);
    });
  const active = () => busy > 0 || Date.now() - lastWorkAt < idleAfterMs;
  const idleDelay = () => Math.min(idleMaxMs, Math.max(pollMs, (Date.now() - lastWorkAt) / 2));
  const offQueued = onJobQueued(() => {
    lastWorkAt = Date.now();
    wakeAll();
  });

  const loop = async (slot: number) => {
    while (!stopped) {
      if (slot > 0 && !active()) {
        await sleep(idleMaxMs);
        continue;
      }
      let job: Job | null = null;
      try {
        job = await claimNext(workerId);
      } catch (e) {
        console.error("[worker] claim failed:", (e as Error).message);
      }
      if (!job) {
        if (active()) {
          await sleep(pollMs);
        } else {
          if (!announcedIdle && opts.log !== false) {
            console.log(`[worker] queue empty: checking less often (up to every ${Math.round(idleMaxMs / 60_000)} min) so the database can sleep`);
          }
          announcedIdle = true;
          await sleep(idleDelay());
        }
        continue;
      }
      busy++;
      lastWorkAt = Date.now();
      announcedIdle = false;
      wakeAll(); // there may be more queued: let the other slots look now
      const started = Date.now();
      if (opts.log !== false) console.log(`[worker ${slot}] ▶ ${job.type} ${job.id} ${JSON.stringify(job.payload).slice(0, 120)}`);
      try {
        const result = await runJob(job);
        await completeJob(job.id, result);
        if (opts.log !== false) console.log(`[worker ${slot}] ✓ ${job.id} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      } catch (e) {
        console.error(`[worker ${slot}] ✗ ${job.id}:`, (e as Error).message);
        await failJob(job, e, !isPermanent(e)).catch(() => {});
      } finally {
        busy--;
        lastWorkAt = Date.now();
      }
    }
  };

  recoverStaleJobs().catch(() => {});
  for (let i = 0; i < concurrency; i++) {
    const p = loop(i).finally(() => running.delete(p));
    running.add(p);
  }
  if (opts.log !== false) console.log(`[worker] started ${workerId} with ${concurrency} slot(s)`);

  return async () => {
    stopped = true;
    offQueued();
    wakeAll();
    await Promise.all(running);
    await closeBrowser();
  };
}
