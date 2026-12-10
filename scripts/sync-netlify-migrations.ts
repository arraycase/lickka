/**
 * Mirrors the drizzle migrations (./drizzle, the source of truth) into netlify/database/migrations,
 * which Netlify Database applies on every deploy. Run after `pnpm db:generate`:
 *
 *   pnpm db:sync-netlify
 *
 * Never edit or delete a file here once it has been deployed: Netlify tracks checksums.
 * test/netlify-migrations.test.ts fails when the two folders drift apart.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "drizzle");
export const NETLIFY_MIGRATIONS_DIR = path.join(root, "netlify/database/migrations");

/** pgvector must exist before the first table that has a vector column. */
const PRELUDE = "CREATE EXTENSION IF NOT EXISTS vector;\n--> statement-breakpoint\n";

/** The files Netlify should have: name → SQL. */
export function expectedNetlifyMigrations(): Map<string, string> {
  const journal = JSON.parse(fs.readFileSync(path.join(SRC, "meta/_journal.json"), "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  const out = new Map<string, string>();
  for (const e of [...journal.entries].sort((a, b) => a.idx - b.idx)) {
    const sql = fs.readFileSync(path.join(SRC, `${e.tag}.sql`), "utf8");
    out.set(`${e.tag}.sql`, e.idx === 0 ? PRELUDE + sql : sql);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(NETLIFY_MIGRATIONS_DIR, { recursive: true });
  let written = 0;
  for (const [name, sql] of expectedNetlifyMigrations()) {
    const file = path.join(NETLIFY_MIGRATIONS_DIR, name);
    if (fs.existsSync(file)) {
      if (fs.readFileSync(file, "utf8") !== sql)
        throw new Error(`${name} differs from drizzle/ but may already be applied on Netlify; write a new migration instead.`);
      continue;
    }
    fs.writeFileSync(file, sql);
    written++;
  }
  console.log(`netlify/database/migrations: ${written} new file(s)`);
}
