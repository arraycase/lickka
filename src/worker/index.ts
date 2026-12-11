import os from "node:os";
import { config } from "../config.js";
import { getDb } from "../db/client.js";
import { flowSteps, type Job } from "../db/schema.js";
import {
  claimNext,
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
import { imageInfo } from "./image.js";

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

async function processUpload(p: ProcessUploadPayload) {
  const storage = getStorage();
  const file = await storage.get(p.key);
  if (!file) throw new Error("Uploaded file not found: " + p.key);
  const addToFlow = async (itemId: string) => {
    if (!p.flowId) return;
    const db = await getDb();
    await db.insert(flowSteps).values({ flowId: p.flowId, itemId, position: p.position ?? 0 }).onConflictDoNothing();
  };
  if (isVideoKey(p.key)) {
    const id = await createVideoItem(file.body, p.key.split(".").pop()!.toLowerCase(), {
      sourceId: p.sourceId,
      platform: p.platform,
      fidelity: p.fidelity,
      title: p.filename.replace(/\.[a-z0-9]+$/i, ""),
    });
    await storage.delete(p.key);
    await addToFlow(id);
    return { itemId: id };
  }
  const dup = await findDuplicate(file.body);
  if (dup) {
    await storage.delete(p.key);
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
  await storage.delete(p.key);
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
  let stopped = false;
  const running = new Set<Promise<void>>();

  const loop = async (slot: number) => {
    while (!stopped) {
      let job: Job | null = null;
      try {
        job = await claimNext(workerId);
      } catch (e) {
        console.error("[worker] claim failed:", (e as Error).message);
      }
      if (!job) {
        await new Promise((r) => setTimeout(r, pollMs));
        continue;
      }
      const started = Date.now();
      if (opts.log !== false) console.log(`[worker ${slot}] ▶ ${job.type} ${job.id} ${JSON.stringify(job.payload).slice(0, 120)}`);
      try {
        const result = await runJob(job);
        await completeJob(job.id, result);
        if (opts.log !== false) console.log(`[worker ${slot}] ✓ ${job.id} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      } catch (e) {
        console.error(`[worker ${slot}] ✗ ${job.id}:`, (e as Error).message);
        await failJob(job, e, !isPermanent(e)).catch(() => {});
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
    await Promise.all(running);
    await closeBrowser();
  };
}
