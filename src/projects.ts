/**
 * Projects: a named group of collections (and whole apps/sites) for one product you are
 * building, with a brief for agents. Over MCP an agent can be scoped to one project, so its
 * searches only return that project's references.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { collections, projectCollections, projectSources, projects, sources, type Project } from "./db/schema.js";
import { newId } from "./lib/ids.js";
import { projectScope } from "./queries.js";
import { getStorage } from "./storage/index.js";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 48) || "project";

async function uniqueSlug(name: string, exceptId?: string) {
  const db = await getDb();
  const base = slugify(name);
  for (let i = 1; i < 100; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const [hit] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug));
    if (!hit || hit.id === exceptId) return slug;
  }
  return `${base}-${Date.now()}`;
}

/** Finds a project by id, slug or (case-insensitive) name. */
export async function resolveProject(ref: string | null | undefined): Promise<Project | null> {
  if (!ref) return null;
  const db = await getDb();
  const r = ref.trim();
  const [hit] = await db
    .select()
    .from(projects)
    .where(sql`${projects.id} = ${r} OR ${projects.slug} = ${r.toLowerCase()} OR lower(${projects.name}) = ${r.toLowerCase()}`)
    .limit(1);
  return hit ?? null;
}

export interface ProjectSummary extends Project {
  collections: Array<{ id: string; name: string; count: number }>;
  apps: Array<{ id: string; name: string; platform: string; iconUrl: string | null }>;
  screens: number;
  elements: number;
  coverUrls: string[];
}

async function summarise(rows: Project[]): Promise<ProjectSummary[]> {
  if (!rows.length) return [];
  const db = await getDb();
  const storage = getStorage();
  const ids = rows.map((r) => r.id);
  const cols = await db
    .select({
      projectId: projectCollections.projectId,
      id: collections.id,
      name: collections.name,
      count: sql<number>`(SELECT count(*) FROM collection_items ci WHERE ci.collection_id = ${collections.id})::int`,
    })
    .from(projectCollections)
    .innerJoin(collections, eq(collections.id, projectCollections.collectionId))
    .where(inArray(projectCollections.projectId, ids))
    .orderBy(asc(projectCollections.position), asc(collections.name));
  const apps = await db
    .select({ projectId: projectSources.projectId, id: sources.id, name: sources.name, platform: sources.platform, iconKey: sources.iconKey })
    .from(projectSources)
    .innerJoin(sources, eq(sources.id, projectSources.sourceId))
    .where(inArray(projectSources.projectId, ids))
    .orderBy(asc(projectSources.position), asc(sources.name));
  const out: ProjectSummary[] = [];
  for (const p of rows) {
    const scope = projectScope(p.id, { id: sql`i.id`, sourceId: sql`i.source_id` });
    const res = (await db.execute(sql`
      SELECT count(*) FILTER (WHERE i.kind = 'screen')::int AS screens,
             count(*) FILTER (WHERE i.kind <> 'screen' AND i.duplicate_of IS NULL)::int AS elements,
             (array_agg(i.thumb_key ORDER BY (i.kind = 'screen') DESC, i.created_at DESC) FILTER (WHERE i.thumb_key IS NOT NULL))[1:4] AS covers
      FROM items i WHERE ${scope}`)) as unknown as { rows: Array<{ screens: number; elements: number; covers: string[] | null }> };
    const r = res.rows[0] ?? { screens: 0, elements: 0, covers: [] };
    out.push({
      ...p,
      collections: cols.filter((c) => c.projectId === p.id).map(({ projectId, ...c }) => ({ ...c, count: Number(c.count) })),
      apps: apps
        .filter((a) => a.projectId === p.id)
        .map((a) => ({ id: a.id, name: a.name, platform: a.platform, iconUrl: a.iconKey ? storage.url(a.iconKey) : null })),
      screens: Number(r.screens),
      elements: Number(r.elements),
      coverUrls: (r.covers ?? []).map((k) => storage.url(k)),
    });
  }
  return out;
}

export async function listProjects() {
  const db = await getDb();
  return summarise(await db.select().from(projects).orderBy(sql`${projects.updatedAt} DESC`));
}

export async function getProject(ref: string) {
  const p = await resolveProject(ref);
  if (!p) return null;
  return (await summarise([p]))[0];
}

export interface ProjectInput {
  name?: string;
  description?: string | null;
  brief?: string | null;
  collectionIds?: string[];
  sourceIds?: string[];
}

export async function createProject(input: ProjectInput & { name: string }) {
  const db = await getDb();
  const id = newId("prj");
  const slug = await uniqueSlug(input.name);
  await db.insert(projects).values({
    id,
    slug,
    name: input.name.trim(),
    description: input.description ?? null,
    brief: input.brief ?? null,
  });
  await setMembers(id, input);
  return { id, slug };
}

export async function updateProject(id: string, input: ProjectInput) {
  const db = await getDb();
  const patch: Partial<Project> = { updatedAt: new Date() };
  if (input.name?.trim()) {
    patch.name = input.name.trim();
    patch.slug = await uniqueSlug(input.name, id);
  }
  if (input.description !== undefined) patch.description = input.description;
  if (input.brief !== undefined) patch.brief = input.brief;
  await db.update(projects).set(patch).where(eq(projects.id, id));
  await setMembers(id, input);
}

/** Replaces the project's collections and/or apps when given. */
async function setMembers(id: string, input: ProjectInput) {
  const db = await getDb();
  if (input.collectionIds) {
    await db.delete(projectCollections).where(eq(projectCollections.projectId, id));
    if (input.collectionIds.length)
      await db
        .insert(projectCollections)
        .values([...new Set(input.collectionIds)].map((collectionId, position) => ({ projectId: id, collectionId, position })))
        .onConflictDoNothing();
  }
  if (input.sourceIds) {
    await db.delete(projectSources).where(eq(projectSources.projectId, id));
    if (input.sourceIds.length)
      await db
        .insert(projectSources)
        .values([...new Set(input.sourceIds)].map((sourceId, position) => ({ projectId: id, sourceId, position })))
        .onConflictDoNothing();
  }
}

export async function addCollectionToProject(projectId: string, collectionId: string) {
  const db = await getDb();
  await db.insert(projectCollections).values({ projectId, collectionId, position: 999 }).onConflictDoNothing();
  await db.update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, projectId));
}

export async function removeCollectionFromProject(projectId: string, collectionId: string) {
  const db = await getDb();
  await db
    .delete(projectCollections)
    .where(and(eq(projectCollections.projectId, projectId), eq(projectCollections.collectionId, collectionId)));
}

export async function deleteProject(id: string) {
  const db = await getDb();
  await db.delete(projects).where(eq(projects.id, id));
}

/** Projects each collection belongs to (for collection cards and menus). */
export async function projectsByCollection(): Promise<Record<string, Array<{ id: string; name: string; slug: string }>>> {
  const db = await getDb();
  const rows = await db
    .select({ collectionId: projectCollections.collectionId, id: projects.id, name: projects.name, slug: projects.slug })
    .from(projectCollections)
    .innerJoin(projects, eq(projects.id, projectCollections.projectId));
  const out: Record<string, Array<{ id: string; name: string; slug: string }>> = {};
  for (const r of rows) (out[r.collectionId] ??= []).push({ id: r.id, name: r.name, slug: r.slug });
  return out;
}
