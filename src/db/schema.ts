import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  vector,
} from "drizzle-orm/pg-core";

export const EMBEDDING_DIMS = 512;

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** Where something came from: a website, an app, an image page, an upload batch, a Figma file. */
export const sources = pgTable("sources", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  platform: text("platform").notNull().default("unknown"),
  name: text("name").notNull(),
  url: text("url"),
  domain: text("domain"),
  fidelity: text("fidelity").notNull().default("inspiration"),
  /** App category, e.g. "Finance" (see APP_CATEGORIES). */
  category: text("category"),
  /** One-line description shown under the app name. */
  tagline: text("tagline"),
  /** App icon / favicon stored in object storage. */
  iconKey: text("icon_key"),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One capture run: a URL at a viewport/device + color scheme. */
export const captures = pgTable(
  "captures",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
    pageUrl: text("page_url"),
    device: text("device"),
    viewportW: integer("viewport_w"),
    viewportH: integer("viewport_h"),
    scale: real("scale"),
    colorScheme: text("color_scheme"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("captures_source_idx").on(t.sourceId)],
);

export interface Classification {
  /** Who decided the design type: the CLIP classifier, rules, Claude, or a person. */
  from: "clip" | "rules" | "claude" | "user";
  /** Who decided the visual styles. "user" styles are never overwritten. */
  stylesFrom: "clip" | "claude" | "user";
  /** Top design types with probabilities (0..1). */
  scores: Array<{ value: string; score: number }>;
  /** Visual styles chosen by the classifier, with scores. */
  styles: Array<{ value: string; score: number }>;
  /** Colour styles measured from the pixels (dark, light, colorful, monochrome). */
  measured: string[];
  /** The classifier was unsure: a person should confirm. */
  needsReview: boolean;
  /** How many of your labelled examples influenced this result. */
  examples: number;
  at: string;
}

export type Bbox = { x: number; y: number; w: number; h: number };
export type Swatch = { hex: string; share: number };

/** Screens, sections and components all live here (kind + parentId). */
export const items = pgTable(
  "items",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    parentId: text("parent_id"),
    sourceId: text("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
    captureId: text("capture_id").references(() => captures.id, { onDelete: "set null" }),
    platform: text("platform").notNull().default("unknown"),
    fidelity: text("fidelity").notNull().default("inspiration"),
    type: text("type"),
    title: text("title"),
    description: text("description"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    patterns: text("patterns").array().notNull().default(sql`'{}'::text[]`),
    elements: text("elements").array().notNull().default(sql`'{}'::text[]`),
    styleTags: text("style_tags").array().notNull().default(sql`'{}'::text[]`),
    colors: jsonb("colors").$type<Swatch[]>().notNull().default([]),
    /** Measured spec: CSS-like styles for components, design tokens for screens. */
    tokens: jsonb("tokens").$type<Record<string, unknown>>().notNull().default({}),
    bbox: jsonb("bbox").$type<Bbox | null>(),
    width: integer("width"),
    height: integer("height"),
    /** Pixels per point (CSS px / iOS pt / Android dp). */
    scale: real("scale").notNull().default(1),
    imageKey: text("image_key"),
    previewKey: text("preview_key"),
    thumbKey: text("thumb_key"),
    html: text("html"),
    textContent: text("text_content"),
    phash: text("phash"),
    quality: integer("quality"),
    isUi: integer("is_ui").notNull().default(1),
    /** pending | enriched | failed | skipped */
    status: text("status").notNull().default("pending"),
    error: text("error"),
    searchText: text("search_text").notNull().default(""),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMS }),
    pageUrl: text("page_url"),
    /**
     * Set when this section/component is the same as one already in the library for this
     * site, device and colour scheme (the nav and footer repeat on every page). Browse lists
     * hide these; the screen still shows them in its overlay.
     */
    duplicateOf: text("duplicate_of"),
    /** What the image is (app-screen, website, illustration, ui-kit…). See DESIGN_TYPES. */
    designType: text("design_type"),
    /** How designType and the visual styles were decided, with scores. */
    classification: jsonb("classification").$type<Classification | null>(),
    /**
     * A recording: the whole video for kind "video" (a scroll-through or an uploaded clip),
     * or, on a section, the clip of it being used (hover, tabs, carousels).
     */
    videoKey: text("video_key"),
    /** Seconds. */
    duration: real("duration"),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("items_source_idx").on(t.sourceId),
    index("items_parent_idx").on(t.parentId),
    index("items_duplicate_idx").on(t.duplicateOf),
    index("items_design_type_idx").on(t.designType),
    index("items_kind_idx").on(t.kind, t.createdAt),
    index("items_fts_idx").using("gin", sql`to_tsvector('english', ${t.searchText})`),
  ],
);

export const collections = pgTable("collections", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: createdAt(),
});

export const collectionItems = pgTable(
  "collection_items",
  {
    collectionId: text("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    note: text("note"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.itemId] })],
);

/**
 * A project groups collections (and whole apps/sites) for one product you are building.
 * Agents can be pointed at a project — over MCP, by id/slug or a project-scoped URL — and
 * then only see its references, plus its brief.
 */
export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  /** Free-form guidance for agents: product, audience, style direction, do's and don'ts. */
  brief: text("brief"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectCollections = pgTable(
  "project_collections",
  {
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.collectionId] })],
);

export const projectSources = pgTable(
  "project_sources",
  {
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    sourceId: text("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.sourceId] })],
);

export type Project = typeof projects.$inferSelect;

/** A named sequence of screens from one app/site (e.g. "Onboarding", "Checkout"). */
export const flows = pgTable(
  "flows",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
    captureId: text("capture_id").references(() => captures.id, { onDelete: "set null" }),
    /** Flow slug from FLOW_TYPES, e.g. "onboarding". */
    type: text("type"),
    name: text("name").notNull(),
    description: text("description"),
    platform: text("platform").notNull().default("unknown"),
    createdAt: createdAt(),
  },
  (t) => [index("flows_source_idx").on(t.sourceId)],
);

export const flowSteps = pgTable(
  "flow_steps",
  {
    flowId: text("flow_id")
      .notNull()
      .references(() => flows.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    /** What the user does on this step to reach the next one (e.g. "Tap Continue"). */
    action: text("action"),
  },
  (t) => [primaryKey({ columns: [t.flowId, t.itemId] }), index("flow_steps_flow_idx").on(t.flowId, t.position)],
);

/** Durable job queue polled by the worker. */
export const jobs = pgTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    /** queued | running | done | failed */
    status: text("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    result: jsonb("result").$type<Record<string, unknown>>(),
    progress: text("progress"),
    lockedBy: text("locked_by"),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("jobs_status_idx").on(t.status, t.createdAt)],
);

/**
 * Personal access tokens, made by a signed-in Google user for the browser extension, MCP clients
 * or scripts. Only a SHA-256 hash is kept; the token itself is shown once, when it is made.
 */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** First characters, so people can tell their tokens apart. */
    prefix: text("prefix").notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("api_tokens_email_idx").on(t.email)],
);

export type Source = typeof sources.$inferSelect;
export type Capture = typeof captures.$inferSelect;
export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
export type Collection = typeof collections.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type Flow = typeof flows.$inferSelect;
