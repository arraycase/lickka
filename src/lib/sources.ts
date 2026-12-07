import { and, eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { sources } from "../db/schema.js";
import { newId } from "./ids.js";

/** Returns an existing source matching (kind, domain|url) or creates one. */
export async function upsertSource(input: {
  kind: string;
  name: string;
  url?: string | null;
  domain?: string | null;
  platform?: string;
  fidelity?: string;
  meta?: Record<string, unknown>;
  matchBy?: "domain" | "url" | "none";
}): Promise<string> {
  const db = await getDb();
  const matchBy = input.matchBy ?? "domain";
  if (matchBy !== "none") {
    const cond =
      matchBy === "domain" && input.domain
        ? and(eq(sources.kind, input.kind), eq(sources.domain, input.domain))
        : input.url
          ? and(eq(sources.kind, input.kind), eq(sources.url, input.url))
          : undefined;
    if (cond) {
      const [existing] = await db.select().from(sources).where(cond);
      if (existing) return existing.id;
    }
  }
  const id = newId("src");
  await db.insert(sources).values({
    id,
    kind: input.kind,
    name: input.name,
    url: input.url ?? null,
    domain: input.domain ?? null,
    platform: input.platform ?? "unknown",
    fidelity: input.fidelity ?? "inspiration",
    meta: input.meta ?? {},
  });
  return id;
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function normaliseUrl(input: string): string {
  const s = input.trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}
