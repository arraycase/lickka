/**
 * Command line:
 *   pnpm worker                         run the capture/enrichment worker (cloud mode)
 *   pnpm migrate                        apply database migrations
 *   pnpm cli capture <url...> [--viewports desktop,mobile] [--scheme light|dark|both] [--ui-elements true]
 *   pnpm cli image <url...> [--all] [--fidelity real-device|inspiration] [--platform ios|android|web]
 *   pnpm cli login <url>                open a browser window, log in, save the session for captures
 *   pnpm cli retag                      re-run tagging for untagged screens
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { and, eq, inArray } from "drizzle-orm";
import { config } from "./config.js";
import { closeDb, getDb, migrate } from "./db/client.js";
import { items } from "./db/schema.js";
import { enqueue } from "./jobs.js";
import { startWorker } from "./worker/index.js";

const [cmd, ...rest] = process.argv.slice(2);
const flags = new Map<string, string>();
const args: string[] = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) {
    const k = rest[i].slice(2);
    const v = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : "true";
    flags.set(k, v);
  } else args.push(rest[i]);
}

async function main() {
  switch (cmd) {
    case "migrate":
      await migrate();
      console.log("Migrations applied.");
      return closeDb();

    case "worker": {
      await migrate();
      const stop = startWorker();
      const shutdown = async () => {
        await stop();
        await closeDb();
        process.exit(0);
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
      // Graceful stop from outside (Windows has no SIGTERM): when this file appears, finish the
      // jobs in hand, then exit. Used by scripts/worker-service.ps1 stop.
      const stopFile = process.env.WORKER_STOP_FILE;
      if (stopFile) {
        const fsSync = await import("node:fs");
        const timer = setInterval(() => {
          if (!fsSync.existsSync(stopFile)) return;
          clearInterval(timer);
          fsSync.rmSync(stopFile, { force: true });
          console.log("[worker] stop requested: finishing current jobs, then exiting");
          void shutdown();
        }, 2000);
      }
      return;
    }

    case "capture":
    case "image": {
      await migrate();
      for (const url of args) {
        const id =
          cmd === "capture"
            ? await enqueue("capture_website", {
                url,
                viewports: flags.get("viewports")?.split(/[\s,]+/).filter(Boolean) as never,
                colorScheme: flags.get("scheme") as never,
                extractComponents: flags.get("ui-elements") === "true",
              })
            : await enqueue("import_image", {
                url,
                allImages: flags.get("all") === "true",
                fidelity: flags.get("fidelity"),
                platform: flags.get("platform"),
              });
        console.log(`queued ${id}  ${url}`);
      }
      if (flags.get("run") === "true") {
        console.log("Running worker until the queue is empty… (Ctrl+C to stop)");
        startWorker();
        return;
      }
      return closeDb();
    }

    case "retag": {
      await migrate();
      const db = await getDb();
      const rows = await db
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.kind, "screen"), inArray(items.status, ["skipped", "failed", "pending"])));
      for (const r of rows) await enqueue("enrich", { itemId: r.id });
      console.log(`queued ${rows.length} screens for tagging`);
      return closeDb();
    }

    case "classify": {
      // Re-run the design type / style classifier over every screen (keeps labels people set).
      await migrate();
      await enqueue("classify", { all: true });
      console.log("queued: classify every screen (the worker in `pnpm start` runs it)");
      return closeDb();
    }

    case "login": {
      const url = args[0];
      if (!url) throw new Error("Usage: pnpm cli login <url>");
      const { chromium } = await import("playwright");
      const browser = await chromium.launch({ headless: false, executablePath: config.worker.chromiumPath });
      const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
      const page = await context.newPage();
      await page.goto(url);
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      await rl.question("Log in in the browser window, then press Enter here to save the session… ");
      rl.close();
      const host = new URL(url).hostname.replace(/^www\./, "");
      const file = path.join(config.dataDir, "auth", `${host}.json`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await context.storageState({ path: file });
      await browser.close();
      console.log(`Saved session → ${file}. Captures of ${host} will now use it.`);
      return;
    }

    default:
      console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
