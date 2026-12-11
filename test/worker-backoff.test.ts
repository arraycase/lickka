import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The queue is mocked: we only count how often the worker asks it for work.
const queue = vi.hoisted(() => ({ jobs: [] as Array<{ id: string; type: string; payload: object; attempts: number }>, claims: 0, listeners: new Set<() => void>() }));
vi.mock("../src/jobs.js", async (orig) => ({
  ...(await orig<typeof import("../src/jobs.js")>()),
  claimNext: vi.fn(async () => {
    queue.claims++;
    return queue.jobs.shift() ?? null;
  }),
  completeJob: vi.fn(async () => {}),
  failJob: vi.fn(async () => {}),
  recoverStaleJobs: vi.fn(async () => {}),
  onJobQueued: (l: () => void) => (queue.listeners.add(l), () => queue.listeners.delete(l)),
}));

const { config } = await import("../src/config.js");
const { startWorker } = await import("../src/worker/index.js");

describe("worker idle back-off", () => {
  let stop: () => Promise<void>;
  beforeEach(() => {
    vi.useFakeTimers();
    queue.claims = 0;
    queue.jobs = [];
    config.worker.idleAfterMs = 2 * 60_000;
    config.worker.idleMaxMs = 6 * 60_000;
  });
  afterEach(async () => {
    const s = stop();
    await vi.runOnlyPendingTimersAsync();
    await s;
    vi.useRealTimers();
  });

  const claimsDuring = async (ms: number) => {
    const before = queue.claims;
    await vi.advanceTimersByTimeAsync(ms);
    return queue.claims - before;
  };

  it("checks often at first, then backs off past Neon's 5-minute sleep window", async () => {
    stop = startWorker({ concurrency: 2, pollMs: 2000, log: false });
    // First 2 minutes: both slots every 2 s, about 120 checks.
    const early = await claimsDuring(2 * 60_000);
    expect(early).toBeGreaterThan(100);
    // After 30 more idle minutes the gap is at its 6-minute cap: at most one check in any 5 minutes.
    await claimsDuring(30 * 60_000);
    expect(await claimsDuring(5 * 60_000)).toBeLessThanOrEqual(1);
    // A whole idle hour costs only about 10 checks.
    expect(await claimsDuring(60 * 60_000)).toBeLessThanOrEqual(11);
  });

  it("wakes straight away when a job is queued in this process", async () => {
    stop = startWorker({ concurrency: 2, pollMs: 2000, log: false });
    await claimsDuring(60 * 60_000); // deep idle
    const before = queue.claims;
    queue.jobs.push({ id: "job_1", type: "unknown-type", payload: {}, attempts: 0 });
    queue.listeners.forEach((l) => l());
    await vi.advanceTimersByTimeAsync(10);
    expect(queue.claims).toBeGreaterThan(before);
    expect(queue.jobs).toHaveLength(0);
    // And it is back to quick checks afterwards.
    expect(await claimsDuring(20_000)).toBeGreaterThan(10);
  });
});
