import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { config } from "../config.js";
import * as schema from "./schema.js";

export type DB = NodePgDatabase<typeof schema>;

let dbPromise: Promise<DB> | null = null;
let closeFn: (() => Promise<void>) | null = null;

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.resolve(here, "../../drizzle");

/**
 * Returns the shared database handle.
 * - DATABASE_URL set   → Postgres (Netlify DB / Neon / any Postgres with pgvector)
 * - DATABASE_URL empty → embedded PGlite stored in DATA_DIR/db (local mode)
 */
export function getDb(): Promise<DB> {
  if (!dbPromise) dbPromise = open();
  return dbPromise;
}

async function open(): Promise<DB> {
  if (config.databaseUrl) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new Pool({ connectionString: config.databaseUrl, max: 5 });
    closeFn = () => pool.end();
    return drizzle(pool, { schema });
  }
  // Non-literal specifiers keep PGlite (WASM) out of serverless bundles; it is only used locally.
  const pglitePkg = "@electric-sql/pglite";
  const vectorPkg = "@electric-sql/pglite-pgvector";
  const drizzlePglite = "drizzle-orm/pglite";
  const { PGlite } = (await import(pglitePkg)) as typeof import("@electric-sql/pglite");
  const { vector } = (await import(vectorPkg)) as typeof import("@electric-sql/pglite-pgvector");
  const { drizzle } = (await import(drizzlePglite)) as typeof import("drizzle-orm/pglite");
  const dir = path.join(config.dataDir, "db");
  fs.mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir, { extensions: { vector } });
  await client.waitReady;
  closeFn = () => client.close();
  return drizzle(client, { schema }) as unknown as DB;
}

/** Creates the pgvector extension and applies pending SQL migrations from ./drizzle. */
export async function migrate(): Promise<void> {
  const db = await getDb();
  const { sql } = await import("drizzle-orm");
  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
  if (config.databaseUrl) {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  } else {
    const migratorPkg = "drizzle-orm/pglite/migrator";
    const { migrate } = (await import(migratorPkg)) as typeof import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder: MIGRATIONS_DIR });
  }
}

export async function closeDb(): Promise<void> {
  if (closeFn) await closeFn();
  dbPromise = null;
  closeFn = null;
}
