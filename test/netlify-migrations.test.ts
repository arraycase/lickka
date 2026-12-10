import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { expectedNetlifyMigrations, NETLIFY_MIGRATIONS_DIR } from "../scripts/sync-netlify-migrations.js";

describe("netlify/database/migrations", () => {
  it("mirrors drizzle/ exactly (run pnpm db:sync-netlify)", () => {
    const expected = expectedNetlifyMigrations();
    const actual = fs.readdirSync(NETLIFY_MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    expect(actual).toEqual([...expected.keys()].sort());
    for (const [name, sql] of expected) expect(fs.readFileSync(path.join(NETLIFY_MIGRATIONS_DIR, name), "utf8"), name).toBe(sql);
  });

  it("uses names Netlify accepts and creates pgvector first", () => {
    const names = [...expectedNetlifyMigrations().keys()];
    for (const n of names) expect(n).toMatch(/^\d+_[a-z0-9_-]+\.sql$/);
    expect([...names].sort()).toEqual(names);
    expect(expectedNetlifyMigrations().get(names[0])).toMatch(/^CREATE EXTENSION IF NOT EXISTS vector/);
  });
});
