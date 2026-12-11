/**
 * Mobbin-style views over the library: apps/sites (sources) with previews and versions,
 * flows (ordered screens), facet counts for filters, and search suggestions.
 */
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { flowSteps, flows, items, sources, type Flow, type Source } from "./db/schema.js";
import { newId } from "./lib/ids.js";
import { itemToDto, projectScope, projectSourceScope, type ItemDto } from "./queries.js";
import { getStorage } from "./storage/index.js";
import { FLOW_GROUPS, SCREEN_PATTERN_GROUPS, UI_ELEMENT_GROUPS, labelOf, type Group } from "./taxonomy.js";

const list = (v?: string | string[]) =>
  v === undefined || v === "" ? [] : (Array.isArray(v) ? v : v.split(",")).filter(Boolean);
const url = (key: string | null | undefined) => (key ? getStorage().url(key) : null);
const rowsOf = (r: unknown) => (r as { rows: Record<string, any>[] }).rows;

/* ------------------------------------------------------------------ Apps */

export interface Preview {
  id: string;
  thumbUrl: string | null;
  previewUrl: string | null;
  width: number | null;
  height: number | null;
  scale: number;
  tags: string[];
}
export type AppDto = Source & {
  iconUrl: string | null;
  screens: number;
  elements: number;
  flowCount: number;
  lastCapturedAt: string | null;
  previews: Preview[];
};

function sourceFromRow(r: Record<string, any>): Source {
  return {
    id: r.id,
    kind: r.kind,
    platform: r.platform,
    name: r.name,
    url: r.url,
    domain: r.domain,
    fidelity: r.fidelity,
    category: r.category,
    tagline: r.tagline,
    iconKey: r.icon_key,
    meta: r.meta ?? {},
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function appFromRow(r: Record<string, any>): AppDto {
  return {
    ...sourceFromRow(r),
    iconUrl: url(r.icon_key),
    screens: Number(r.screens ?? 0),
    elements: Number(r.elements ?? 0),
    flowCount: Number(r.flow_count ?? 0),
    lastCapturedAt: r.last_at ? new Date(r.last_at).toISOString() : null,
    previews: ((r.previews as any[]) ?? []).map((p) => ({
      id: p.id,
      thumbUrl: url(p.thumb_key ?? p.preview_key),
      previewUrl: url(p.preview_key ?? p.thumb_key),
      width: p.width,
      height: p.height,
      scale: p.scale ?? 1,
      tags: p.tags ?? [],
    })),
  };
}

const APP_COLUMNS = sql`
  s.*,
  (SELECT count(*) FROM items i WHERE i.source_id = s.id AND i.kind = 'screen')::int AS screens,
  (SELECT count(*) FROM items i WHERE i.source_id = s.id AND i.kind <> 'screen' AND i.duplicate_of IS NULL)::int AS elements,
  (SELECT count(*) FROM flows f WHERE f.source_id = s.id)::int AS flow_count,
  (SELECT max(i.created_at) FROM items i WHERE i.source_id = s.id) AS last_at,
  (SELECT json_agg(x) FROM (
     SELECT i.id, i.thumb_key, i.preview_key, i.width, i.height, i.scale, i.tags FROM items i
     WHERE i.source_id = s.id AND i.kind = 'screen' AND i.is_ui = 1
     ORDER BY (CASE WHEN 'dark' = ANY(i.tags) THEN 1 ELSE 0 END),
              (CASE WHEN 'desktop' = ANY(i.tags) THEN 0 ELSE 1 END),
              (CASE WHEN 'landing' = ANY(i.patterns) THEN 0 ELSE 1 END),
              i.created_at, i.position
     LIMIT 3) x) AS previews`;

export async function listApps(p: {
  platform?: string | string[];
  category?: string | string[];
  q?: string;
  sort?: "latest" | "oldest" | "name" | "screens";
  projectId?: string;
  limit?: number;
  offset?: number;
}) {
  const db = await getDb();
  const where: SQL[] = [sql`EXISTS (SELECT 1 FROM items i WHERE i.source_id = s.id AND i.kind = 'screen')`];
  if (p.projectId) where.push(projectSourceScope(p.projectId, sql`s.id`));
  const platforms = list(p.platform);
  if (platforms.length) where.push(sql`s.platform IN (${sql.join(platforms.map((x) => sql`${x}`), sql`, `)})`);
  const cats = list(p.category);
  if (cats.length) where.push(sql`s.category IN (${sql.join(cats.map((x) => sql`${x}`), sql`, `)})`);
  if (p.q?.trim()) {
    const like = `%${p.q.trim()}%`;
    where.push(sql`(s.name ILIKE ${like} OR s.domain ILIKE ${like} OR s.tagline ILIKE ${like} OR s.category ILIKE ${like})`);
  }
  const order =
    p.sort === "name"
      ? sql`lower(s.name)`
      : p.sort === "screens"
        ? sql`screens DESC`
        : p.sort === "oldest"
          ? sql`last_at ASC`
          : sql`last_at DESC NULLS LAST`;
  const limit = Math.min(Math.max(p.limit ?? 48, 1), 200);
  const cond = sql.join(where, sql` AND `);
  const res = await db.execute(sql`
    SELECT ${APP_COLUMNS} FROM sources s WHERE ${cond}
    ORDER BY ${order}, s.id LIMIT ${limit} OFFSET ${p.offset ?? 0}`);
  const total = await db.execute(sql`SELECT count(*)::int AS n FROM sources s WHERE ${cond}`);
  return { total: Number(rowsOf(total)[0]?.n ?? 0), apps: rowsOf(res).map(appFromRow) };
}

export async function getApp(id: string) {
  const db = await getDb();
  const res = await db.execute(sql`SELECT ${APP_COLUMNS} FROM sources s WHERE s.id = ${id}`);
  const row = rowsOf(res)[0];
  if (!row) return null;
  const app = appFromRow(row);

  const versions = rowsOf(
    await db.execute(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS version,
             count(*) FILTER (WHERE kind = 'screen')::int AS screens,
             count(*) FILTER (WHERE kind <> 'screen' AND duplicate_of IS NULL)::int AS elements
      FROM items WHERE source_id = ${id} GROUP BY 1 ORDER BY 1 DESC`),
  ).map((r) => ({ version: String(r.version), screens: Number(r.screens), elements: Number(r.elements) }));

  const devices = rowsOf(
    await db.execute(sql`
      SELECT t AS device, count(*)::int AS n FROM items, unnest(tags) t
      WHERE source_id = ${id} AND kind = 'screen' AND t IN ('desktop', 'tablet', 'mobile-web')
      GROUP BY t ORDER BY n DESC`),
  ).map((r) => ({ device: String(r.device), count: Number(r.n) }));

  // Design tokens of the site: latest desktop/light screen that has them.
  const [tokenScreen] = await db
    .select({ id: items.id, tokens: items.tokens })
    .from(items)
    .where(and(eq(items.sourceId, id), eq(items.kind, "screen"), sql`${items.tokens} ? 'colors'`))
    .orderBy(
      sql`CASE WHEN 'dark' = ANY(${items.tags}) THEN 1 ELSE 0 END`,
      sql`CASE WHEN 'desktop' = ANY(${items.tags}) THEN 0 ELSE 1 END`,
      sql`${items.createdAt} DESC`,
    )
    .limit(1);

  return { app, versions, devices, tokens: tokenScreen?.tokens ?? null, tokensScreenId: tokenScreen?.id ?? null };
}

export async function updateApp(
  id: string,
  patch: Partial<Pick<Source, "name" | "category" | "tagline" | "platform" | "url" | "fidelity">>,
) {
  const db = await getDb();
  const [src] = await db.select().from(sources).where(eq(sources.id, id));
  if (!src) return;
  await db
    .update(sources)
    .set({ ...patch, ...(patch.name ? { meta: { ...src.meta, nameFrom: "user" } } : {}), updatedAt: new Date() })
    .where(eq(sources.id, id));
  // Platform/fidelity live on items too (filters use them).
  const itemPatch: Record<string, string> = {};
  if (patch.platform) itemPatch.platform = patch.platform;
  if (patch.fidelity) itemPatch.fidelity = patch.fidelity;
  if (Object.keys(itemPatch).length) await db.update(items).set(itemPatch).where(eq(items.sourceId, id));
  if (patch.platform) await db.update(flows).set({ platform: patch.platform }).where(eq(flows.sourceId, id));
}

export async function setAppIcon(id: string, png: Buffer) {
  const key = `sources/${id}/icon-${Date.now().toString(36)}.png`;
  await getStorage().put(key, png, "image/png");
  const db = await getDb();
  await db.update(sources).set({ iconKey: key, updatedAt: new Date() }).where(eq(sources.id, id));
  return url(key);
}

/* ----------------------------------------------------------------- Flows */

export type FlowSummary = Flow & {
  sourceName: string;
  sourceIconUrl: string | null;
  steps: number;
  previews: Preview[];
};

export async function listFlows(p: {
  platform?: string | string[];
  sourceId?: string;
  type?: string | string[];
  category?: string | string[];
  q?: string;
  itemId?: string;
  /** Device tag (desktop, mobile-web, ...) the flow's first screen carries. */
  tag?: string;
  projectId?: string;
  limit?: number;
  offset?: number;
}) {
  const db = await getDb();
  const where: SQL[] = [sql`TRUE`];
  if (p.projectId) where.push(projectSourceScope(p.projectId, sql`f.source_id`));
  if (p.tag)
    where.push(sql`EXISTS (SELECT 1 FROM flow_steps fs JOIN items i ON i.id = fs.item_id
      WHERE fs.flow_id = f.id AND ${p.tag} = ANY(i.tags))`);
  const platforms = list(p.platform);
  if (platforms.length) where.push(sql`f.platform IN (${sql.join(platforms.map((x) => sql`${x}`), sql`, `)})`);
  const types = list(p.type);
  if (types.length) where.push(sql`f.type IN (${sql.join(types.map((x) => sql`${x}`), sql`, `)})`);
  const cats = list(p.category);
  if (cats.length) where.push(sql`s.category IN (${sql.join(cats.map((x) => sql`${x}`), sql`, `)})`);
  if (p.sourceId) where.push(sql`f.source_id = ${p.sourceId}`);
  if (p.itemId) where.push(sql`EXISTS (SELECT 1 FROM flow_steps fs WHERE fs.flow_id = f.id AND fs.item_id = ${p.itemId})`);
  if (p.q?.trim()) {
    const like = `%${p.q.trim()}%`;
    where.push(sql`(f.name ILIKE ${like} OR f.type ILIKE ${like} OR s.name ILIKE ${like} OR f.description ILIKE ${like})`);
  }
  const cond = sql.join(where, sql` AND `);
  const limit = Math.min(Math.max(p.limit ?? 48, 1), 200);
  const res = await db.execute(sql`
    SELECT f.*, s.name AS source_name, s.icon_key AS source_icon,
      (SELECT count(*) FROM flow_steps fs WHERE fs.flow_id = f.id)::int AS steps,
      (SELECT json_agg(x) FROM (
         SELECT i.id, i.thumb_key, i.preview_key, i.width, i.height, i.scale, i.tags FROM flow_steps fs
         JOIN items i ON i.id = fs.item_id WHERE fs.flow_id = f.id ORDER BY fs.position LIMIT 4) x) AS previews
    FROM flows f JOIN sources s ON s.id = f.source_id
    WHERE ${cond}
    ORDER BY f.created_at DESC, f.id LIMIT ${limit} OFFSET ${p.offset ?? 0}`);
  const total = await db.execute(
    sql`SELECT count(*)::int AS n FROM flows f JOIN sources s ON s.id = f.source_id WHERE ${cond}`,
  );
  return {
    total: Number(rowsOf(total)[0]?.n ?? 0),
    flows: rowsOf(res).map(
      (r): FlowSummary => ({
        id: r.id,
        sourceId: r.source_id,
        captureId: r.capture_id,
        type: r.type,
        name: r.name,
        description: r.description,
        platform: r.platform,
        createdAt: r.created_at,
        sourceName: r.source_name,
        sourceIconUrl: url(r.source_icon),
        steps: Number(r.steps),
        previews: ((r.previews as any[]) ?? []).map((x) => ({
          id: x.id,
          thumbUrl: url(x.thumb_key ?? x.preview_key),
          previewUrl: url(x.preview_key ?? x.thumb_key),
          width: x.width,
          height: x.height,
          scale: x.scale ?? 1,
          tags: x.tags ?? [],
        })),
      }),
    ),
  };
}

export async function getFlow(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({ flow: flows, source: sources })
    .from(flows)
    .innerJoin(sources, eq(flows.sourceId, sources.id))
    .where(eq(flows.id, id));
  if (!row) return null;
  const steps = await db
    .select({ step: flowSteps, item: items })
    .from(flowSteps)
    .innerJoin(items, eq(items.id, flowSteps.itemId))
    .where(eq(flowSteps.flowId, id))
    .orderBy(asc(flowSteps.position));
  return {
    flow: row.flow,
    source: { ...row.source, iconUrl: url(row.source.iconKey) },
    steps: steps.map((s) => ({ position: s.step.position, action: s.step.action, item: itemToDto(s.item, row.source) as ItemDto })),
  };
}

export async function createFlow(input: {
  name: string;
  type?: string | null;
  description?: string | null;
  sourceId?: string;
  itemIds?: string[];
  platform?: string;
}) {
  const db = await getDb();
  let sourceId = input.sourceId;
  let platform = input.platform;
  if (!sourceId && input.itemIds?.length) {
    const [first] = await db.select().from(items).where(eq(items.id, input.itemIds[0]));
    if (!first) throw new Error("Unknown item " + input.itemIds[0]);
    sourceId = first.sourceId;
    platform ??= first.platform;
  }
  if (!sourceId) throw new Error("sourceId or itemIds required");
  if (!platform) {
    const [src] = await db.select().from(sources).where(eq(sources.id, sourceId));
    platform = src?.platform ?? "unknown";
  }
  const id = newId("flw");
  await db.insert(flows).values({
    id,
    sourceId,
    name: input.name,
    type: input.type ?? null,
    description: input.description ?? null,
    platform,
  });
  if (input.itemIds?.length) await setFlowSteps(id, input.itemIds);
  return id;
}

export async function setFlowSteps(flowId: string, itemIds: string[], actions?: Array<string | null>) {
  const db = await getDb();
  await db.delete(flowSteps).where(eq(flowSteps.flowId, flowId));
  const unique = [...new Set(itemIds)];
  if (unique.length)
    await db.insert(flowSteps).values(
      unique.map((itemId, position) => ({ flowId, itemId, position, action: actions?.[position] ?? null })),
    );
}

export async function updateFlow(
  id: string,
  patch: { name?: string; type?: string | null; description?: string | null; itemIds?: string[]; actions?: Array<string | null> },
) {
  const db = await getDb();
  const fields: Partial<typeof flows.$inferInsert> = {};
  if (patch.name !== undefined) fields.name = patch.name;
  if (patch.type !== undefined) fields.type = patch.type;
  if (patch.description !== undefined) fields.description = patch.description;
  if (Object.keys(fields).length) await db.update(flows).set(fields).where(eq(flows.id, id));
  if (patch.itemIds) await setFlowSteps(id, patch.itemIds, patch.actions);
}

export async function deleteFlow(id: string) {
  const db = await getDb();
  await db.delete(flows).where(eq(flows.id, id));
}

/** Creates flows (one per viewport/scheme combination) for a multi-URL capture. */
export async function createCaptureFlows(input: {
  sourceId: string;
  name: string;
  type?: string | null;
  combos: string[];
}) {
  const ids: Record<string, string> = {};
  for (const combo of input.combos) {
    const [vp, scheme] = combo.split(":");
    const suffix = input.combos.length > 1 ? ` (${vp}${scheme === "dark" ? ", dark" : ""})` : "";
    ids[combo] = await createFlow({ sourceId: input.sourceId, name: input.name + suffix, type: input.type, platform: "web" });
  }
  return ids;
}

/* ---------------------------------------------------------------- Facets */

/** Counts for every filter value, scoped to a set of platforms (and optionally one app). */
export async function facets(p: { platform?: string | string[]; sourceId?: string; projectId?: string; tag?: string }) {
  const db = await getDb();
  const platforms = list(p.platform);
  const itemCond = sql.join(
    [
      sql`TRUE`,
      ...(platforms.length ? [sql`i.platform IN (${sql.join(platforms.map((x) => sql`${x}`), sql`, `)})`] : []),
      ...(p.sourceId ? [sql`i.source_id = ${p.sourceId}`] : []),
      ...(p.projectId ? [projectScope(p.projectId, { id: sql`i.id`, sourceId: sql`i.source_id` })] : []),
      ...(p.tag ? [sql`${p.tag} = ANY(i.tags)`] : []),
    ],
    sql` AND `,
  );
  const srcCond = sql.join(
    [
      sql`EXISTS (SELECT 1 FROM items i WHERE i.source_id = s.id AND i.kind = 'screen')`,
      ...(platforms.length ? [sql`s.platform IN (${sql.join(platforms.map((x) => sql`${x}`), sql`, `)})`] : []),
      ...(p.sourceId ? [sql`s.id = ${p.sourceId}`] : []),
      ...(p.projectId ? [projectSourceScope(p.projectId, sql`s.id`)] : []),
    ],
    sql` AND `,
  );
  const flowCond = sql.join(
    [
      sql`f.type IS NOT NULL`,
      ...(platforms.length ? [sql`f.platform IN (${sql.join(platforms.map((x) => sql`${x}`), sql`, `)})`] : []),
      ...(p.sourceId ? [sql`f.source_id = ${p.sourceId}`] : []),
      ...(p.projectId ? [projectSourceScope(p.projectId, sql`f.source_id`)] : []),
    ],
    sql` AND `,
  );
  const res = await db.execute(sql`
    SELECT 'pattern' AS facet, v AS value, count(*)::int AS n FROM items i, unnest(i.patterns) v
      WHERE i.kind = 'screen' AND ${itemCond} GROUP BY v
    UNION ALL
    SELECT 'element', v, count(*)::int FROM items i, unnest(i.elements) v
      WHERE i.kind = 'screen' AND ${itemCond} GROUP BY v
    UNION ALL
    SELECT 'ui', i.type, count(*)::int FROM items i
      WHERE i.kind IN ('section', 'component') AND i.type IS NOT NULL AND i.duplicate_of IS NULL AND ${itemCond} GROUP BY i.type
    UNION ALL
    SELECT 'flow', f.type, count(*)::int FROM flows f WHERE ${flowCond} GROUP BY f.type
    UNION ALL
    SELECT 'category', s.category, count(*)::int FROM sources s
      WHERE s.category IS NOT NULL AND ${srcCond} GROUP BY s.category
    UNION ALL
    SELECT 'platform', i.platform, count(*)::int FROM items i WHERE i.kind = 'screen' GROUP BY i.platform
    UNION ALL
    SELECT 'style', v, count(*)::int FROM items i, unnest(i.style_tags) v
      WHERE i.kind = 'screen' AND ${itemCond} GROUP BY v
    UNION ALL
    SELECT 'design', i.design_type, count(*)::int FROM items i
      WHERE i.kind IN ('screen', 'video') AND i.design_type IS NOT NULL AND ${itemCond} GROUP BY i.design_type
    UNION ALL
    SELECT 'kind', i.kind, count(*)::int FROM items i
      WHERE i.duplicate_of IS NULL AND ${itemCond} GROUP BY i.kind
    UNION ALL
    SELECT 'interaction', i.type, count(*)::int FROM items i
      WHERE i.kind = 'video' AND i.type IS NOT NULL AND ${itemCond} GROUP BY i.type
    UNION ALL
    SELECT 'review', 'needs-review', count(*)::int FROM items i
      WHERE i.kind = 'screen' AND (i.classification->>'needsReview')::boolean = true AND ${itemCond}`);
  const out: Record<string, Record<string, number>> = {
    pattern: {},
    element: {},
    ui: {},
    flow: {},
    category: {},
    platform: {},
    style: {},
    design: {},
    review: {},
    kind: {},
    interaction: {},
  };
  for (const r of rowsOf(res)) if (r.value) out[r.facet][r.value] = Number(r.n);
  return out;
}

/* ----------------------------------------------------------- Suggestions */

function matchGroups(groups: Group[], q: string, counts: Record<string, number>, max: number) {
  const needle = q.trim().toLowerCase();
  const all = groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group, count: counts[i.slug] ?? 0 })));
  const hits = needle
    ? all.filter((i) => i.label.toLowerCase().includes(needle) || i.slug.includes(needle.replace(/\s+/g, "-")))
    : all.filter((i) => i.count > 0);
  const seen = new Set<string>();
  return hits
    .filter((i) => (seen.has(i.slug) ? false : (seen.add(i.slug), true)))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, max);
}

/** What the search box offers while typing: apps, screen patterns, UI elements, flows. */
export async function suggest(q: string, platform?: string | string[]) {
  const db = await getDb();
  const counts = await facets({ platform });
  const platforms = list(platform);
  const like = `%${q.trim()}%`;
  const apps = await db
    .select({ id: sources.id, name: sources.name, platform: sources.platform, category: sources.category, iconKey: sources.iconKey })
    .from(sources)
    .where(
      and(
        q.trim() ? sql`(${sources.name} ILIKE ${like} OR ${sources.domain} ILIKE ${like})` : sql`TRUE`,
        platforms.length ? inArray(sources.platform, platforms) : sql`TRUE`,
        sql`EXISTS (SELECT 1 FROM items i WHERE i.source_id = ${sources.id} AND i.kind = 'screen')`,
      ),
    )
    .orderBy(sql`${sources.updatedAt} DESC`)
    .limit(6);
  return {
    apps: apps.map((a) => ({ id: a.id, name: a.name, platform: a.platform, category: a.category, iconUrl: url(a.iconKey) })),
    patterns: matchGroups(SCREEN_PATTERN_GROUPS, q, counts.pattern, 8),
    elements: matchGroups(UI_ELEMENT_GROUPS, q, { ...counts.element, ...counts.ui }, 8),
    flows: matchGroups(FLOW_GROUPS, q, counts.flow, 6),
    categories: Object.entries(counts.category)
      .filter(([c]) => !q.trim() || c.toLowerCase().includes(q.trim().toLowerCase()))
      .map(([label, count]) => ({ label, count }))
      .slice(0, 6),
  };
}

export { labelOf };
