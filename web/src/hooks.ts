import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

/** Minimal data hook: fetches on mount / when the path changes, with refresh + optional polling. */
export function useApi<T>(path: string | null, opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const current = useRef(path);
  current.current = path;

  const load = useCallback(async () => {
    if (!path) return;
    try {
      const d = await api<T>(path);
      if (current.current === path) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (current.current === path) setError((e as Error).message);
    } finally {
      if (current.current === path) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setLoading(Boolean(path));
    load();
    if (!opts.pollMs) return;
    const t = setInterval(load, opts.pollMs);
    return () => clearInterval(t);
  }, [load, opts.pollMs]);

  return { data, error, loading, refresh: load, setData };
}

/**
 * Paged list with "load more" / infinite scroll. `path` must not contain limit/offset;
 * `pick` extracts the rows and total from a page.
 */
export function usePaged<P, R>(path: string | null, pick: (page: P) => { rows: R[]; total: number }, pageSize = 48) {
  const [rows, setRows] = useState<R[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const gen = useRef(0);
  const pickRef = useRef(pick);
  pickRef.current = pick;

  const fetchPage = useCallback(
    async (offset: number, g: number) => {
      if (!path) return;
      setLoading(true);
      try {
        const sep = path.includes("?") ? "&" : "?";
        const page = await api<P>(`${path}${sep}limit=${pageSize}&offset=${offset}`);
        if (g !== gen.current) return;
        const { rows: r, total: t } = pickRef.current(page);
        setRows((prev) => (offset === 0 ? r : [...prev, ...r]));
        setTotal(t);
        setDone(offset + r.length >= t || r.length < pageSize);
      } finally {
        if (g === gen.current) setLoading(false);
      }
    },
    [path, pageSize],
  );

  useEffect(() => {
    gen.current++;
    setRows([]);
    setDone(false);
    fetchPage(0, gen.current);
  }, [fetchPage]);

  const more = useCallback(() => {
    if (!loading && !done) fetchPage(rows.length, gen.current);
  }, [loading, done, rows.length, fetchPage]);
  const reload = useCallback(() => {
    gen.current++;
    fetchPage(0, gen.current);
  }, [fetchPage]);

  return { rows, total, loading, done, more, reload };
}

/** Calls `onVisible` when the returned ref's element scrolls into view (infinite scroll). */
export function useInView(onVisible: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cb = useRef(onVisible);
  cb.current = onVisible;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && cb.current(), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useKey(key: string, handler: (e: KeyboardEvent) => void, enabled = true) {
  const h = useRef(handler);
  h.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === key && (!typing || key === "Escape")) h.current(e);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [key, enabled]);
}

export function copy(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

/** Copies an image (any format) to the clipboard as PNG. */
export async function copyImage(url: string) {
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  const png = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/png"));
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
