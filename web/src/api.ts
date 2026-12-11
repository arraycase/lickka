import { authHeader, markDenied } from "./auth";

export type Kind = "screen" | "section" | "component" | "video";

export interface Swatch {
  hex: string;
  share: number;
}

export interface Item {
  id: string;
  kind: Kind;
  parentId: string | null;
  sourceId: string;
  captureId: string | null;
  platform: string;
  fidelity: string;
  type: string | null;
  title: string | null;
  description: string | null;
  tags: string[];
  patterns: string[];
  elements: string[];
  styleTags: string[];
  colors: Swatch[];
  tokens: Record<string, any>;
  bbox: { x: number; y: number; w: number; h: number } | null;
  width: number | null;
  height: number | null;
  scale: number;
  html: string | null;
  textContent: string | null;
  quality: number | null;
  isUi: number;
  status: string;
  error: string | null;
  pageUrl: string | null;
  duplicateOf?: string | null;
  /** What the image is: app-screen, website, illustration… */
  designType?: string | null;
  classification?: Classification | null;
  position: number;
  createdAt: string;
  imageUrl: string | null;
  previewUrl: string | null;
  thumbUrl: string | null;
  /** The video for kind "video"; on a section, the clip of it being used. */
  videoUrl?: string | null;
  /** Seconds. */
  duration?: number | null;
  hasEmbedding: boolean;
  sourceName?: string;
  sourceUrl?: string | null;
  sourceIconUrl?: string | null;
  similarity?: number;
}

export interface Source {
  id: string;
  kind: string;
  platform: string;
  name: string;
  url: string | null;
  domain: string | null;
  fidelity: string;
  category: string | null;
  tagline: string | null;
  iconKey: string | null;
  iconUrl?: string | null;
  meta: Record<string, any>;
  createdAt: string;
}

export interface Preview {
  id: string;
  thumbUrl: string | null;
  previewUrl: string | null;
  width: number | null;
  height: number | null;
  scale: number;
  tags: string[];
}

export interface App extends Source {
  iconUrl: string | null;
  screens: number;
  elements: number;
  flowCount: number;
  lastCapturedAt: string | null;
  previews: Preview[];
}

export interface AppDetail {
  app: App;
  versions: Array<{ version: string; screens: number; elements: number }>;
  devices: Array<{ device: string; count: number }>;
  tokens: Record<string, any> | null;
  tokensScreenId: string | null;
}

export interface Capture {
  id: string;
  pageUrl: string | null;
  device: string | null;
  viewportW: number | null;
  viewportH: number | null;
  scale: number | null;
  colorScheme: string | null;
  createdAt: string;
}

export interface ItemDetail {
  item: Item;
  source: Source;
  capture: Capture | null;
  parent: Item | null;
  sections: Item[];
  components: Item[];
  /** Recordings of this page (scroll-throughs). */
  videos: Item[];
  collections: Array<{ id: string; name: string }>;
  flows: Array<{ id: string; name: string; type: string | null; position: number }>;
  /** Pages of the same site where this section/component also appears (it and its repeats). */
  appearsOn: Array<{ itemId: string; screenId: string; pageUrl: string | null; title: string | null }>;
  canonicalId: string;
}

export interface FlowSummary {
  id: string;
  sourceId: string;
  type: string | null;
  name: string;
  description: string | null;
  platform: string;
  createdAt: string;
  sourceName: string;
  sourceIconUrl: string | null;
  steps: number;
  previews: Preview[];
}

export interface FlowDetail {
  flow: { id: string; sourceId: string; type: string | null; name: string; description: string | null; platform: string; createdAt: string };
  source: Source & { iconUrl: string | null };
  steps: Array<{ position: number; action: string | null; item: Item }>;
}

export interface Collection {
  id: string;
  name: string;
  description: string | null;
  count: number;
  coverUrl: string | null;
  coverUrls: string[];
  createdAt: string;
  projects?: Array<{ id: string; name: string; slug: string }>;
}

export interface Project {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  brief: string | null;
  createdAt: string;
  updatedAt: string;
  collections: Array<{ id: string; name: string; count: number }>;
  apps: Array<{ id: string; name: string; platform: string; iconUrl: string | null }>;
  screens: number;
  elements: number;
  coverUrls: string[];
}

/** Measured facts about a web page section (items.tokens.section). */
export interface SectionInfo {
  layout: "grid" | "split" | "centered" | "two-column" | "stack";
  columns: number;
  repeats: number;
  align: "center" | "left";
  background: string | null;
  theme: "dark" | "light";
  gradient: boolean;
  backgroundImage: boolean;
  heading: string | null;
  headingSize: number | null;
  headingFont: string | null;
  subheading: string | null;
  counts: Record<string, number>;
  height: number;
}

export interface Job {
  id: string;
  type: string;
  payload: Record<string, any>;
  status: "queued" | "running" | "done" | "failed";
  attempts: number;
  error: string | null;
  result: Record<string, any> | null;
  progress: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface Entry {
  slug: string;
  label: string;
}
export interface Group {
  group: string;
  items: Entry[];
}

export interface Classification {
  from: "clip" | "rules" | "claude" | "user";
  stylesFrom: "clip" | "claude" | "user";
  scores: Array<{ value: string; score: number }>;
  styles: Array<{ value: string; score: number }>;
  measured: string[];
  needsReview: boolean;
  examples: number;
  at: string;
}

export interface Taxonomy {
  platforms: string[];
  fidelities: string[];
  kinds: string[];
  categories: string[];
  screenPatterns: Group[];
  uiElements: Group[];
  flowTypes: Group[];
  sectionTypes: string[];
  componentTypes: string[];
  styleTags: string[];
  designTypes: Array<{ slug: string; label: string }>;
  visualStyles: string[];
}

export type Facets = Record<
  "pattern" | "element" | "ui" | "flow" | "category" | "platform" | "style" | "design" | "review" | "kind" | "interaction",
  Record<string, number>
>;

export interface Suggestions {
  apps: Array<{ id: string; name: string; platform: string; category: string | null; iconUrl: string | null }>;
  patterns: Array<Entry & { group: string; count: number }>;
  elements: Array<Entry & { group: string; count: number }>;
  flows: Array<Entry & { group: string; count: number }>;
  categories: Array<{ label: string; count: number }>;
}

const TOKEN_KEY = "design-library-token";
export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? "";
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const authorization = await authHeader(getToken());
  if (authorization) headers.set("authorization", authorization);
  if (init.body && !(init.body instanceof FormData) && !(init.body instanceof Blob) && !headers.has("content-type")) headers.set("content-type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (res.status === 401) {
    window.dispatchEvent(new Event("auth-required"));
    throw new ApiError(401, "Unauthorized");
  }
  if (res.status === 403) {
    const message = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Not allowed";
    markDenied(message);
    throw new ApiError(403, message);
  }
  if (!res.ok) throw new ApiError(res.status, (await res.text()) || res.statusText);
  return res.json() as Promise<T>;
}

export const qs = (params: Record<string, string | number | undefined | null | false>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "" && v !== false) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

/** Appends the API token to file URLs when auth is on (images can't send headers). */
export const fileUrl = (url: string | null | undefined) => {
  if (!url) return "";
  const t = getToken();
  return t && url.includes("/files/") ? `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(t)}` : url;
};

/* ------------------------------------------------------------------ uploads */

/** Netlify functions take request bodies up to 6 MB, so files go up in parts of at most this. */
const PART_BYTES = 4 * 1024 * 1024;
/** Small files ride along in the main request until it reaches this size. */
const INLINE_BUDGET = 4 * 1024 * 1024;

export const isVideoFile = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(f.name);
export const isGifFile = (f: File) => f.type === "image/gif" || /\.gif$/i.test(f.name);

const uploadId = () => `up_${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20)}`;

/**
 * Uploads files of any size: small ones in the form itself, large ones (long videos) in
 * 4 MB parts first. `fields` are the form fields of POST /api/uploads (name, platform…).
 */
export async function uploadFiles(
  files: File[],
  fields: Record<string, string | undefined>,
  onProgress?: (sent: number, total: number) => void,
): Promise<{ sourceId: string; flowId?: string; jobIds: string[] }> {
  const total = files.reduce((n, f) => n + f.size, 0);
  let sent = 0;
  let inline = 0;
  const fd = new FormData();
  const chunked: Array<{ upload: string; name: string; type: string; size: number; parts: number }> = [];
  for (const f of files) {
    if (f.size <= PART_BYTES && inline + f.size <= INLINE_BUDGET) {
      fd.append("files", f);
      inline += f.size;
      continue;
    }
    const upload = uploadId();
    const parts = Math.max(1, Math.ceil(f.size / PART_BYTES));
    for (let i = 0; i < parts; i++) {
      const body = f.slice(i * PART_BYTES, Math.min(f.size, (i + 1) * PART_BYTES));
      for (let attempt = 1; ; attempt++) {
        try {
          await api(`/api/uploads/parts/${upload}/${i}`, { method: "PUT", body, headers: { "content-type": "application/octet-stream" } });
          break;
        } catch (e) {
          if (attempt >= 3 || (e instanceof ApiError && e.status < 500 && e.status !== 429)) throw e;
          await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
      }
      sent += body.size;
      onProgress?.(sent, total);
    }
    chunked.push({ upload, name: f.name, type: f.type, size: f.size, parts });
  }
  for (const [k, v] of Object.entries(fields)) if (v) fd.set(k, v);
  if (chunked.length) fd.set("chunked", JSON.stringify(chunked));
  const r = await api<{ sourceId: string; flowId?: string; jobIds: string[] }>("/api/uploads", { method: "POST", body: fd });
  onProgress?.(total, total);
  return r;
}
