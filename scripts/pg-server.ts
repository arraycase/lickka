/**
 * Dev helper: exposes an in-memory PGlite (with pgvector) over the Postgres wire protocol,
 * so the "cloud" code path (DATABASE_URL + node-postgres) can be tested without installing Postgres.
 *   pnpm tsx scripts/pg-server.ts   →  DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres
 */
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const db = await PGlite.create({ extensions: { vector } });
const server = new PGLiteSocketServer({ db, port: 5433, host: "127.0.0.1", maxConnections: 20 });
await server.start();
console.log("pg wire server on 127.0.0.1:5433");
