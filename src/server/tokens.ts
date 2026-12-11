import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { apiTokens } from "../db/schema.js";
import { newId } from "../lib/ids.js";

/** Personal access tokens start with this, so they are easy to spot (and to scan for in leaks). */
export const TOKEN_PREFIX = "dlk_";
export const MAX_TOKENS_PER_USER = 20;

export interface TokenInfo {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Where tokens live. The default is the database; tests pass an in-memory one. */
export interface TokenStore {
  /** The active token with this hash, or null. */
  find(hash: string): Promise<{ id: string; email: string } | null>;
  touch(id: string): Promise<void>;
  list(email: string): Promise<TokenInfo[]>;
  create(row: { id: string; email: string; name: string; tokenHash: string; prefix: string }): Promise<void>;
  /** Revokes the token if it belongs to this email. Returns whether one was revoked. */
  revoke(id: string, email: string): Promise<boolean>;
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function newToken() {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), prefix: token.slice(0, TOKEN_PREFIX.length + 6) };
}

export const looksLikePersonalToken = (t: string) => t.startsWith(TOKEN_PREFIX) && t.length > 20 && t.length < 100;

/** Makes a token for this person. The plain token is returned once and never stored. */
export async function createToken(store: TokenStore, email: string, name: string) {
  const existing = await store.list(email);
  if (existing.length >= MAX_TOKENS_PER_USER) throw new Error(`You already have ${MAX_TOKENS_PER_USER} tokens. Revoke one you no longer use first.`);
  const clean = name.trim().slice(0, 60) || "Token";
  const { token, hash, prefix } = newToken();
  const id = newId("tok");
  await store.create({ id, email, name: clean, tokenHash: hash, prefix });
  return { id, name: clean, prefix, token };
}

/* ------------------------------------------------------------------ database store */

// Writing last-used on every request would be a write per call; once a minute per token is plenty.
const touched = new Map<string, number>();

export const dbTokenStore: TokenStore = {
  async find(hash) {
    const db = await getDb();
    const [row] = await db
      .select({ id: apiTokens.id, email: apiTokens.email })
      .from(apiTokens)
      .where(and(eq(apiTokens.tokenHash, hash), isNull(apiTokens.revokedAt)));
    return row ?? null;
  },
  async touch(id) {
    const now = Date.now();
    if (now - (touched.get(id) ?? 0) < 60_000) return;
    touched.set(id, now);
    const db = await getDb();
    await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, id));
  },
  async list(email) {
    const db = await getDb();
    const rows = await db
      .select()
      .from(apiTokens)
      .where(and(eq(apiTokens.email, email), isNull(apiTokens.revokedAt)))
      .orderBy(desc(apiTokens.createdAt));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      prefix: r.prefix,
      createdAt: r.createdAt.toISOString(),
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    }));
  },
  async create(row) {
    const db = await getDb();
    await db.insert(apiTokens).values(row);
  },
  async revoke(id, email) {
    const db = await getDb();
    const out = await db
      .update(apiTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiTokens.id, id), eq(apiTokens.email, email), isNull(apiTokens.revokedAt)))
      .returning({ id: apiTokens.id });
    return out.length > 0;
  },
};

/** For tests: the same behaviour, kept in memory. */
export function memoryTokenStore(): TokenStore & { rows: Array<{ id: string; email: string; name: string; tokenHash: string; prefix: string; revoked: boolean; lastUsedAt: string | null; createdAt: string }> } {
  const rows: Array<{ id: string; email: string; name: string; tokenHash: string; prefix: string; revoked: boolean; lastUsedAt: string | null; createdAt: string }> = [];
  return {
    rows,
    async find(hash) {
      const r = rows.find((x) => x.tokenHash === hash && !x.revoked);
      return r ? { id: r.id, email: r.email } : null;
    },
    async touch(id) {
      const r = rows.find((x) => x.id === id);
      if (r) r.lastUsedAt = new Date().toISOString();
    },
    async list(email) {
      return rows
        .filter((r) => r.email === email && !r.revoked)
        .map(({ id, name, prefix, createdAt, lastUsedAt }) => ({ id, name, prefix, createdAt, lastUsedAt }));
    },
    async create(row) {
      rows.push({ ...row, revoked: false, lastUsedAt: null, createdAt: new Date().toISOString() });
    },
    async revoke(id, email) {
      const r = rows.find((x) => x.id === id && x.email === email && !x.revoked);
      if (r) r.revoked = true;
      return !!r;
    },
  };
}
