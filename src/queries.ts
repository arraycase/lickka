import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { getDb } from "./db/client.js";
import {
  captures,
  collectionItems,
  collections,
  items,
  sources,
  type Item,
  type Source,
} from "./db/schema.js";
import { newId } from "./lib/ids.js";
import { agentImageKey } from "./lib/keys.js";
import { getStorage } from "./storage/index.js";

/* ------------------------------------------------------------------ DTOs */

export type ItemDto = Omit<Item, "embedding" | "searchText" | "imageKey" | "previewKey" | "thumbKey" | "videoKey"> & {
  imageUrl: string | null;
  previewUrl: string | null;
  thumbUrl: string | null;
  videoUrl: string | null;
  hasEmbedding: boolean;
  sourceName?: string;
  sourceUrl?: string | null;
  sourceIconUrl?: string | null;
};

type SourceRef = { name: string; url: string | null; iconKey?: string | null };

export function itemToDto(item: Item, source?: SourceRef | null): ItemDto {
  const storage = getStorage();
  const { embedding, searchText, imageKey, previewKey, thumbKey, videoKey, ...rest } = item;
  return {
    ...rest,
    videoUrl: videoKey ? storage.url(videoKey) : null,
    imageUrl: imageKey ? storage.url(imageKey) : null,
    previewUrl: previewKey ? storage.url(previewKey) : imageKey ? storage.url(imageKey) : null,
    thumbUrl: thumbKey ? storage.url(thumbKey) : previewKey ? storage.url(previewKey) : null,
    hasEmbedding: Array.isArray(embedding) && embedding.length > 0,
    ...(source
      ? {
          sourceName: source.name,
          sourceUrl: source.url,
          sourceIconUrl: source.iconKey ? storage.url(source.iconKey) : null,
        }
      : {}),
  };
}

/* --------------------------------------------------------------- Search */

export interface SearchParams {
  q?: string;
  kind?: string | string[];
  platform?: string | string[];
  fidelity?: string | string[];
  type?: string | string[];
  /** Visual style tags (any of). */
  style?: string | string[];
  /** What the image is: app-screen, website, illustration… (any of). */
  designType?: string | string[];
  /** Only items the classifier was unsure about. */
  needsReview?: boolean;
  /** Only items with a recording (videos, and sections with an interaction clip). */
  hasVideo?: boolean;
  sourceId?: string;
  collectionId?: string;
  parentId?: string;
  status?: string;
  /** Screen patterns (any of). */
  pattern?: string | string[];
  /** UI elements on a screen (any of). */
  element?: string | string[];
  /** Free tag, e.g. "desktop", "mobile-web", "dark". */
  tag?: string | string[];
  /** App category of the source (any of). */
  category?: string | string[];
  captureId?: string;
  /** Capture date (YYYY-MM-DD): one "version" of an app. */
  version?: string;
  sort?: "latest" | "oldest" | "quality" | "position";
  /** Only items in this project's collections or from its apps/sites. */
  projectId?: string;
  /** Include repeats of a site's nav/footer/etc. Default: only when listing a screen's parts or a collection. */
  includeDuplicates?: boolean;
  /** Text embedding of `q` (CLIP space) for semantic ranking, when available. */
  embedding?: number[] | null;
  limit?: number;
  offset?: number;
}

const list = (v?: string | string[]) =>
  v === undefined || v === "" ? [] : (Array.isArray(v) ? v : v.split(",")).filter(Boolean);

/** Postgres text[] literal parameter. */
export const pgArray = (v: string[]) => sql`${"{" + v.map((x) => `"${x.replace(/(["\\])/g, "\\$1")}"`).join(",") + "}"}::text[]`;

export const vectorLiteral = (v: number[]) => `[${v.map((n) => Number(n.toFixed(6))).join(",")}]`;

export async function searchItems(p: SearchParams) {
  const db = await getDb();
  const where: SQL[] = [];
  const kinds = list(p.kind);
  if (kinds.length) where.push(inArray(items.kind, kinds));
  const platforms = list(p.platform);
  if (platforms.length) where.push(inArray(items.platform, platforms));
  const fids = list(p.fidelity);
  if (fids.length) where.push(inArray(items.fidelity, fids));
  const types = list(p.type);
  if (types.length) where.push(inArray(items.type, types));
  const styles = list(p.style);
  if (styles.length) where.push(sql`${items.styleTags} && ${pgArray(styles)}`);
  const designTypes = list(p.designType);
  if (designTypes.length) where.push(inArray(items.designType, designTypes));
  if (p.needsReview) where.push(sql`(${items.classification}->>'needsReview')::boolean = true`);
  if (p.hasVideo) where.push(sql`${items.videoKey} IS NOT NULL`);
  if (p.sourceId) where.push(eq(items.sourceId, p.sourceId));
  if (p.parentId) where.push(eq(items.parentId, p.parentId));
  if (p.status) where.push(eq(items.status, p.status));
  const patterns = list(p.pattern);
  if (patterns.length) where.push(sql`${items.patterns} && ${pgArray(patterns)}`);
  const elements = list(p.element);
  if (elements.length) where.push(sql`${items.elements} && ${pgArray(elements)}`);
  const tagList = list(p.tag);
  if (tagList.length) where.push(sql`${items.tags} && ${pgArray(tagList)}`);
  const cats = list(p.category);
  if (cats.length) where.push(inArray(sources.category, cats));
  if (p.captureId) where.push(eq(items.captureId, p.captureId));
  if (p.version) where.push(sql`to_char(${items.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD') = ${p.version}`);
  if (p.collectionId)
    where.push(
      sql`${items.id} IN (SELECT item_id FROM collection_items WHERE collection_id = ${p.collectionId})`,
    );
  if (p.projectId) where.push(projectScope(p.projectId));
  if (!(p.includeDuplicates ?? Boolean(p.parentId || p.collectionId))) where.push(isNull(items.duplicateOf));

  const q = p.q?.trim();
  let score: SQL | null = null;
  let textMatchSql: SQL | null = null;
  if (q) {
    const tsq = sql`websearch_to_tsquery('english', ${q})`;
    const doc = sql`to_tsvector('english', ${items.searchText})`;
    const textMatch = sql`(${doc} @@ ${tsq} OR ${items.searchText} ILIKE ${"%" + q + "%"})`;
    textMatchSql = textMatch;
    if (p.embedding?.length) {
      const vec = sql`${vectorLiteral(p.embedding)}::vector`;
      // Text hits rank first; CLIP similarity orders everything and surfaces visual matches.
      score = sql`(CASE WHEN ${textMatch} THEN 1 ELSE 0 END + ts_rank(${doc}, ${tsq}) + COALESCE(1 - (${items.embedding} <=> ${vec}), 0) * 2)`;
      where.push(sql`(${textMatch} OR ${items.embedding} IS NOT NULL)`);
    } else {
      score = sql`(ts_rank(${doc}, ${tsq}) + CASE WHEN ${items.searchText} ILIKE ${"%" + q + "%"} THEN 0.05 ELSE 0 END)`;
      where.push(textMatch);
    }
  }

  const cond = where.length ? and(...where) : undefined;
  const limit = Math.min(Math.max(p.limit ?? 40, 1), 200);
  const rows = await db
    .select({ item: items, sourceName: sources.name, sourceUrl: sources.url, sourceIcon: sources.iconKey })
    .from(items)
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .where(cond)
    .orderBy(
      ...(score ? [desc(score)] : []),
      ...(p.sort === "oldest"
        ? [asc(items.createdAt), asc(items.position)]
        : p.sort === "position"
          ? [asc(items.position), asc(items.createdAt)]
          : p.sort === "quality"
            ? [sql`${items.quality} DESC NULLS LAST`, desc(items.createdAt)]
            : [desc(items.createdAt), asc(items.position)]),
      asc(items.id),
    )
    .limit(limit)
    .offset(p.offset ?? 0);
  const semantic = Boolean(q && p.embedding?.length);
  const [{ count, textCount }] = await db
    .select({
      count: sql<number>`count(*)::int`,
      textCount: textMatchSql ? sql<number>`count(*) FILTER (WHERE ${textMatchSql})::int` : sql<number>`0`,
    })
    .from(items)
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .where(cond);
  return {
    /** Items considered. In semantic mode every embedded item is ranked, so this is the whole pool. */
    total: Number(count),
    /** Items whose text matches the query (keyword hits); these rank first. */
    textMatches: q ? Number(textCount) : undefined,
    mode: semantic ? ("semantic" as const) : q ? ("text" as const) : ("browse" as const),
    items: rows.map((r) => itemToDto(r.item, { name: r.sourceName, url: r.sourceUrl, iconKey: r.sourceIcon })),
  };
}

/** Items a project can see: those in its collections, and everything from its apps/sites. */
export function projectScope(projectId: string, col: { id: SQL; sourceId: SQL } = { id: sql`${items.id}`, sourceId: sql`${items.sourceId}` }): SQL {
  return sql`(${col.id} IN (SELECT ci.item_id FROM collection_items ci
      JOIN project_collections pc ON pc.collection_id = ci.collection_id WHERE pc.project_id = ${projectId})
    OR ${col.sourceId} IN (SELECT ps.source_id FROM project_sources ps WHERE ps.project_id = ${projectId}))`;
}

/** Apps/sites a project touches: pinned ones, and the apps of items saved in its collections. */
export function projectSourceScope(projectId: string, sourceCol: SQL): SQL {
  return sql`(${sourceCol} IN (SELECT ps.source_id FROM project_sources ps WHERE ps.project_id = ${projectId})
    OR ${sourceCol} IN (SELECT i2.source_id FROM items i2 JOIN collection_items ci ON ci.item_id = i2.id
      JOIN project_collections pc ON pc.collection_id = ci.collection_id WHERE pc.project_id = ${projectId}))`;
}

/* ----------------------------------------------------------------- Items */

export async function getItem(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({ item: items, source: sources })
    .from(items)
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .where(eq(items.id, id));
  if (!row) return null;
  const capture = row.item.captureId
    ? ((await db.select().from(captures).where(eq(captures.id, row.item.captureId)))[0] ?? null)
    : null;
  const children = await db
    .select()
    .from(items)
    .where(eq(items.parentId, id))
    .orderBy(asc(items.kind), asc(items.position));
  const parent = row.item.parentId
    ? ((await db.select().from(items).where(eq(items.id, row.item.parentId)))[0] ?? null)
    : null;
  const inCollections = await db
    .select({ id: collections.id, name: collections.name })
    .from(collectionItems)
    .innerJoin(collections, eq(collectionItems.collectionId, collections.id))
    .where(eq(collectionItems.itemId, id));
  // The same nav/footer/... on other pages of this site.
  const canonical = row.item.duplicateOf ?? row.item.id;
  const appearsOn =
    row.item.kind === "screen"
      ? []
      : ((
          (await db.execute(sql`
            SELECT i.id, p.id AS screen_id, p.page_url, p.title FROM items i JOIN items p ON p.id = i.parent_id
            WHERE i.id = ${canonical} OR i.duplicate_of = ${canonical} ORDER BY i.created_at`)) as unknown as {
            rows: Array<{ id: string; screen_id: string; page_url: string | null; title: string | null }>;
          }
        ).rows.map((r) => ({ itemId: r.id, screenId: r.screen_id, pageUrl: r.page_url, title: r.title })));
  const inFlows = await db.execute(sql`
    SELECT f.id, f.name, f.type, fs.position FROM flow_steps fs JOIN flows f ON f.id = fs.flow_id
    WHERE fs.item_id = ${row.item.parentId ?? id} ORDER BY f.created_at`);
  return {
    item: itemToDto(row.item, row.source),
    flows: (inFlows as unknown as { rows: Array<{ id: string; name: string; type: string | null; position: number }> }).rows,
    source: row.source,
    capture,
    parent: parent ? itemToDto(parent) : null,
    sections: children.filter((c) => c.kind === "section").map((c) => itemToDto(c)),
    components: children.filter((c) => c.kind === "component").map((c) => itemToDto(c)),
    videos: children.filter((c) => c.kind === "video").map((c) => itemToDto(c)),
    collections: inCollections,
    canonicalId: canonical,
    appearsOn,
  };
}

export async function similarItems(id: string, opts: { limit?: number; sameKind?: boolean } = {}) {
  const db = await getDb();
  const [base] = await db.select().from(items).where(eq(items.id, id));
  if (!base?.embedding?.length) return [];
  const vec = sql`${vectorLiteral(base.embedding)}::vector`;
  const where = [ne(items.id, id), isNotNull(items.embedding), isNull(items.duplicateOf)];
  if (opts.sameKind !== false) where.push(eq(items.kind, base.kind));
  const rows = await db
    .select({
      item: items,
      sourceName: sources.name,
      sourceUrl: sources.url,
      sourceIcon: sources.iconKey,
      distance: sql<number>`${items.embedding} <=> ${vec}`,
    })
    .from(items)
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .where(and(...where))
    .orderBy(sql`${items.embedding} <=> ${vec}`)
    .limit(Math.min(opts.limit ?? 24, 100));
  return rows.map((r) => ({
    ...itemToDto(r.item, { name: r.sourceName, url: r.sourceUrl, iconKey: r.sourceIcon }),
    similarity: Number((1 - Number(r.distance)).toFixed(4)),
  }));
}

export async function updateItem(
  id: string,
  patch: Partial<Pick<Item, "title" | "description" | "tags" | "type" | "fidelity" | "platform">>,
) {
  const db = await getDb();
  await db.update(items).set(patch).where(eq(items.id, id));
  await refreshSearchText(id);
}

export async function deleteItem(id: string) {
  const db = await getDb();
  const storage = getStorage();
  const doomed = await db
    .select()
    .from(items)
    .where(sql`${items.id} = ${id} OR ${items.parentId} = ${id}`);
  for (const it of doomed)
    for (const key of [it.imageKey, it.previewKey, it.thumbKey, it.videoKey, agentImageKey(it.id)])
      if (key) await storage.delete(key).catch(() => {});
  await db.delete(items).where(sql`${items.id} = ${id} OR ${items.parentId} = ${id}`);
}

/** Rebuilds the full-text document from all descriptive fields. */
export async function refreshSearchText(id: string) {
  const db = await getDb();
  await db.execute(sql`
    UPDATE items i SET search_text = concat_ws(' ',
      i.title, i.type, replace(i.type, '-', ' '), replace(i.design_type, '-', ' '), i.kind, i.platform, i.fidelity, i.description,
      i.tokens->'section'->>'subheading', i.tokens->'section'->>'layout',
      array_to_string(i.tags, ' '), array_to_string(i.patterns, ' '),
      array_to_string(i.elements, ' '), array_to_string(i.style_tags, ' '),
      left(coalesce(i.text_content, ''), 2000),
      (SELECT concat_ws(' ', s.name, s.domain, s.category) FROM sources s WHERE s.id = i.source_id))
    WHERE i.id = ${id}`);
}

/* --------------------------------------------------------------- Sources */

export async function listSources() {
  const db = await getDb();
  const rows = await db
    .select({
      source: sources,
      screens: sql<number>`count(${items.id}) FILTER (WHERE ${items.kind} = 'screen')::int`,
      total: sql<number>`count(${items.id})::int`,
      coverKey: sql<string | null>`(array_agg(${items.thumbKey} ORDER BY ${items.createdAt}) FILTER (WHERE ${items.kind} = 'screen'))[1]`,
    })
    .from(sources)
    .leftJoin(items, eq(items.sourceId, sources.id))
    .groupBy(sources.id)
    .orderBy(desc(sources.createdAt));
  const storage = getStorage();
  return rows.map((r) => ({
    ...r.source,
    screens: Number(r.screens),
    total: Number(r.total),
    coverUrl: r.coverKey ? storage.url(r.coverKey) : null,
  }));
}

export async function getSource(id: string) {
  const db = await getDb();
  const [source] = await db.select().from(sources).where(eq(sources.id, id));
  if (!source) return null;
  const caps = await db
    .select()
    .from(captures)
    .where(eq(captures.sourceId, id))
    .orderBy(desc(captures.createdAt));
  const screens = await db
    .select()
    .from(items)
    .where(and(eq(items.sourceId, id), eq(items.kind, "screen")))
    .orderBy(asc(items.createdAt), asc(items.position));
  return {
    source: { ...source, iconUrl: source.iconKey ? getStorage().url(source.iconKey) : null },
    captures: caps,
    screens: screens.map((s) => itemToDto(s, source)),
  };
}

export async function deleteSource(id: string) {
  const db = await getDb();
  const storage = getStorage();
  const doomed = await db.select().from(items).where(eq(items.sourceId, id));
  for (const it of doomed)
    for (const key of [it.imageKey, it.previewKey, it.thumbKey, it.videoKey, agentImageKey(it.id)])
      if (key) await storage.delete(key).catch(() => {});
  await db.delete(sources).where(eq(sources.id, id));
}

/* ----------------------------------------------------------- Collections */

export async function listCollections() {
  const db = await getDb();
  const rows = await db
    .select({
      collection: collections,
      count: sql<number>`count(${collectionItems.itemId})::int`,
      coverKey: sql<string | null>`(array_agg(${items.thumbKey} ORDER BY ${collectionItems.addedAt} DESC))[1]`,
      coverKeys: sql<string[] | null>`(array_agg(${items.thumbKey} ORDER BY ${collectionItems.addedAt} DESC) FILTER (WHERE ${items.thumbKey} IS NOT NULL))[1:4]`,
    })
    .from(collections)
    .leftJoin(collectionItems, eq(collectionItems.collectionId, collections.id))
    .leftJoin(items, eq(items.id, collectionItems.itemId))
    .groupBy(collections.id)
    .orderBy(desc(collections.createdAt));
  const storage = getStorage();
  return rows.map((r) => ({
    ...r.collection,
    count: Number(r.count),
    coverUrl: r.coverKey ? storage.url(r.coverKey) : null,
    coverUrls: (r.coverKeys ?? []).map((k) => storage.url(k)),
  }));
}

export async function createCollection(name: string, description?: string) {
  const db = await getDb();
  const id = newId("col");
  await db.insert(collections).values({ id, name, description: description ?? null });
  return { id, name, description: description ?? null };
}

export async function deleteCollection(id: string) {
  const db = await getDb();
  await db.delete(collections).where(eq(collections.id, id));
}

export async function addToCollection(collectionId: string, itemId: string, note?: string) {
  const db = await getDb();
  await db
    .insert(collectionItems)
    .values({ collectionId, itemId, note: note ?? null })
    .onConflictDoNothing();
}

export async function removeFromCollection(collectionId: string, itemId: string) {
  const db = await getDb();
  await db
    .delete(collectionItems)
    .where(and(eq(collectionItems.collectionId, collectionId), eq(collectionItems.itemId, itemId)));
}

/* ------------------------------------------------------------------ Stats */

export async function stats() {
  const db = await getDb();
  const rows = await db
    .select({ kind: items.kind, count: sql<number>`count(*)::int` })
    .from(items)
    .groupBy(items.kind);
  const [{ count: sourceCount }] = await db.select({ count: sql<number>`count(*)::int` }).from(sources);
  const facets = await db.execute(sql`
    SELECT 'type' AS facet, type AS value, count(*)::int AS count FROM items WHERE type IS NOT NULL GROUP BY type
    UNION ALL SELECT 'platform', platform, count(*)::int FROM items GROUP BY platform
    UNION ALL SELECT 'fidelity', fidelity, count(*)::int FROM items GROUP BY fidelity
    UNION ALL SELECT 'style', s, count(*)::int FROM items, unnest(style_tags) s GROUP BY s`);
  return {
    sources: Number(sourceCount),
    byKind: Object.fromEntries(rows.map((r) => [r.kind, Number(r.count)])),
    facets: facets.rows as Array<{ facet: string; value: string; count: number }>,
  };
}
