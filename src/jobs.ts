import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { jobs, type Job } from "./db/schema.js";
import { newId } from "./lib/ids.js";

export type JobType = "capture_website" | "record_website" | "import_image" | "process_upload" | "enrich" | "classify";

export interface CaptureWebsitePayload {
  url: string;
  viewports?: Array<"desktop" | "tablet" | "mobile">;
  colorScheme?: "light" | "dark" | "both";
  maxHeight?: number;
  /** Also cut out UI elements (buttons, cards, inputs…). Off unless asked for. */
  extractComponents?: boolean;
  /** When this URL is one step of a flow: flow id per "viewport:scheme", and the step position. */
  flow?: { ids: Record<string, string>; position: number };
  /** Also record a scroll-through and per-section interaction clips (default: yes). */
  record?: boolean;
}

/** Videos of a captured page: one scroll-through per screen, and a clip per section. */
export interface RecordWebsitePayload {
  url: string;
  colorScheme?: "light" | "dark";
  screens: Array<{ screenId: string; viewport: "desktop" | "tablet" | "mobile" }>;
}

export interface ImportImagePayload {
  url: string;
  /** Import every large image on the page instead of only the main one. */
  allImages?: boolean;
  fidelity?: string;
  platform?: string;
  name?: string;
  /** Videos and animated GIFs found: "ui-interaction" files them under UI interactions. */
  videoType?: string;
}

export interface ProcessUploadPayload {
  key: string;
  filename: string;
  sourceId: string;
  fidelity: string;
  platform: string;
  /** Add the screen to this flow at this position. */
  flowId?: string;
  position?: number;
  /** Page the image was saved from (browser extension). */
  pageUrl?: string;
  /** Title to use instead of the file name. */
  title?: string;
  /** Videos and animated GIFs: "ui-interaction" files them under UI interactions. */
  videoType?: string;
  /** A large file sent in parts: uploads/parts/<upload>/0..parts-1, joined into `key`. */
  upload?: string;
  parts?: number;
}

export interface EnrichPayload {
  itemId: string;
}

/** Re-run the design classifier around one item, or over the whole library. */
export interface ClassifyPayload {
  near?: string;
  all?: boolean;
  /** Only screens never classified (items from before the classifier existed). */
  missing?: boolean;
}

const MAX_ATTEMPTS = 3;

export async function enqueue(type: JobType, payload: object): Promise<string> {
  const db = await getDb();
  const id = newId("job");
  await db.insert(jobs).values({ id, type, payload: payload as Record<string, unknown> });
  for (const wake of jobListeners) wake();
  return id;
}

/* A worker in this same process (local mode, or jobs a running job queues itself, like enrich)
 * hears about new jobs at once instead of waiting for its next poll. */
const jobListeners = new Set<() => void>();
export function onJobQueued(listener: () => void) {
  jobListeners.add(listener);
  return () => void jobListeners.delete(listener);
}

/** Atomically claims the oldest queued job (safe with several workers). */
export async function claimNext(workerId: string): Promise<Job | null> {
  const db = await getDb();
  const res = await db.execute(sql`
    UPDATE jobs SET status = 'running', started_at = now(), attempts = attempts + 1, locked_by = ${workerId}
    WHERE id = (
      SELECT id FROM jobs WHERE status = 'queued'
      ORDER BY CASE type WHEN 'enrich' THEN 1 WHEN 'record_website' THEN 2 ELSE 0 END, created_at
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING id`);
  const id = (res.rows[0] as { id?: string } | undefined)?.id;
  if (!id) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
  return job ?? null;
}

export async function completeJob(id: string, result: Record<string, unknown> = {}) {
  const db = await getDb();
  await db
    .update(jobs)
    .set({ status: "done", result, finishedAt: new Date(), progress: null })
    .where(eq(jobs.id, id));
}

export async function failJob(job: Job, error: unknown, retryable = true) {
  const db = await getDb();
  const message = error instanceof Error ? error.message : String(error);
  const retry = retryable && job.attempts < MAX_ATTEMPTS;
  await db
    .update(jobs)
    .set({
      status: retry ? "queued" : "failed",
      error: message.slice(0, 2000),
      finishedAt: retry ? null : new Date(),
    })
    .where(eq(jobs.id, job.id));
}

export async function setProgress(id: string, progress: string) {
  const db = await getDb();
  await db.update(jobs).set({ progress }).where(eq(jobs.id, id));
}

/** Requeues jobs left "running" by a crashed worker. */
export async function recoverStaleJobs(olderThanMinutes = 30) {
  const db = await getDb();
  await db
    .update(jobs)
    .set({ status: "queued", lockedBy: null })
    .where(
      and(
        eq(jobs.status, "running"),
        lt(jobs.startedAt, new Date(Date.now() - olderThanMinutes * 60_000)),
      ),
    );
}

export async function listJobs(opts: { limit?: number; status?: string[] } = {}) {
  const db = await getDb();
  return db
    .select()
    .from(jobs)
    .where(opts.status?.length ? inArray(jobs.status, opts.status) : undefined)
    .orderBy(desc(jobs.createdAt))
    .limit(opts.limit ?? 50);
}

export async function getJob(id: string) {
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
  return job ?? null;
}

export async function retryJob(id: string) {
  const db = await getDb();
  await db
    .update(jobs)
    .set({ status: "queued", attempts: 0, error: null, finishedAt: null })
    .where(eq(jobs.id, id));
}
