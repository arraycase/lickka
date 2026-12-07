export type Kind = "screen" | "section" | "component";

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
  position: number;
  createdAt: string;
  imageUrl: string | null;
  previewUrl: string | null;
  thumbUrl: string | null;
  hasEmbedding: boolean;
  sourceName?: string;
  sourceUrl?: string | null;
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
  meta: Record<string, any>;
  createdAt: string;
  screens?: number;
  total?: number;
  coverUrl?: string | null;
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
  collections: Array<{ id: string; name: string }>;
}

export interface Collection {
  id: string;
  name: string;
  description: string | null;
  count: number;
  coverUrl: string | null;
  createdAt: string;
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

export interface Taxonomy {
  platforms: string[];
  fidelities: string[];
  kinds: string[];
  screenTypes: string[];
  sectionTypes: string[];
  componentTypes: string[];
  styleTags: string[];
}

const TOKEN_KEY = "design-library-token";
export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? "";
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("content-type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (res.status === 401) {
    window.dispatchEvent(new Event("auth-required"));
    throw new ApiError(401, "Unauthorized");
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
