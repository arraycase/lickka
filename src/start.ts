/**
 * Local mode: one process runs the API + MCP server, the web app (built files) and,
 * unless EMBEDDED_WORKER=false, the capture/enrichment worker.
 *
 *   pnpm start          → http://localhost:8787
 */
import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { config } from "./config.js";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { getDb, migrate } from "./db/client.js";
import { items } from "./db/schema.js";
import { enqueue } from "./jobs.js";
import { createApp } from "./server/app.js";
import { tryEmbedText } from "./worker/embed.js";
import { claudeEnabled } from "./worker/enrich.js";
import { startWorker } from "./worker/index.js";

async function main() {
  await migrate();
  const app = createApp({ embedText: tryEmbedText });

  const webDist = path.resolve("web/dist");
  if (fs.existsSync(webDist)) {
    app.use("/*", serveStatic({ root: path.relative(process.cwd(), webDist) }));
    const index = fs.readFileSync(path.join(webDist, "index.html"), "utf8");
    app.get("*", (c) => c.html(index));
  } else {
    app.get("/", (c) => c.text("Web app not built yet. Run `pnpm build` (or `pnpm dev` for live reload)."));
  }

  serve({ fetch: app.fetch, port: config.server.port }, (info) => {
    console.log(`\n  Design Library  →  http://localhost:${info.port}`);
    console.log(`  MCP endpoint    →  http://localhost:${info.port}/mcp`);
    console.log(`  Database        →  ${config.databaseUrl ? "Postgres (DATABASE_URL)" : `PGlite at ${path.join(config.dataDir, "db")}`}`);
    console.log(`  Images          →  ${config.storage.driver === "r2" ? `R2 bucket ${config.storage.r2.bucket}` : path.join(config.dataDir, "files")}`);
    console.log(`  Claude tagging  →  ${claudeEnabled() ? config.claude.model : "off (set ANTHROPIC_API_KEY)"}`);
    console.log(`  Embeddings      →  ${config.embeddings.mode}\n`);
  });

  if (config.worker.embedded) {
    const stop = startWorker();
    // Classify screens saved before the classifier existed (cheap no-op when there are none).
    void backfillClassification();
    const shutdown = async () => {
      await stop();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

async function backfillClassification() {
  try {
    const db = await getDb();
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(items)
      .where(and(eq(items.kind, "screen"), isNull(items.classification), ne(items.status, "pending")));
    if (row && row.n > 0) await enqueue("classify", { missing: true });
  } catch (e) {
    console.warn("[classify] backfill not queued:", (e as Error).message);
  }
}
