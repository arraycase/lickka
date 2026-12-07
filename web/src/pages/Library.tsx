import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api, qs, type Item, type Taxonomy } from "../api";
import { Button, cx, Empty, Grid, Select } from "../components/ui";
import { useApi, useDebounced } from "../hooks";

const KINDS = [
  { value: "screen", label: "Screens" },
  { value: "section", label: "Sections" },
  { value: "component", label: "Components" },
];
const PAGE = 48;

export default function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const kind = params.get("kind") ?? "screen";
  const [q, setQ] = useState(params.get("q") ?? "");
  const debouncedQ = useDebounced(q, 350);
  const filters = {
    platform: params.get("platform") ?? "",
    fidelity: params.get("fidelity") ?? "",
    type: params.get("type") ?? "",
    style: params.get("style") ?? "",
  };
  const { data: tax } = useApi<Taxonomy>("/api/taxonomy");
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k === "kind") next.delete("type");
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== debouncedQ) set("q", debouncedQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const query = useMemo(
    () => qs({ kind, q: params.get("q"), ...filters, limit: PAGE }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params],
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ total: number; items: Item[] }>(`/api/items${query}`)
      .then((r) => {
        if (!alive) return;
        setItems(r.items);
        setTotal(r.total);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [query]);

  const loadMore = async () => {
    const r = await api<{ total: number; items: Item[] }>(`/api/items${query}&offset=${items.length}`);
    setItems((prev) => [...prev, ...r.items]);
  };

  const typeOptions =
    kind === "screen" ? tax?.screenTypes : kind === "section" ? tax?.sectionTypes : tax?.componentTypes;
  const activeFilters = Object.values(filters).some(Boolean) || params.get("q");

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <div className="flex rounded-xl border border-zinc-200 bg-white p-1">
          {KINDS.map((k) => (
            <button
              key={k.value}
              onClick={() => set("kind", k.value)}
              className={cx(
                "rounded-lg px-4 py-1.5 text-sm font-medium transition",
                kind === k.value ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100",
              )}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="relative flex-1">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${kind}s — try “dark pricing table”, “onboarding”, “glassmorphism card”`}
            className="w-full rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm shadow-sm outline-none focus:border-zinc-400"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={filters.type} onChange={(v) => set("type", v)} options={typeOptions ?? []} placeholder="Any type" />
        <Select value={filters.platform} onChange={(v) => set("platform", v)} options={tax?.platforms ?? []} placeholder="Any platform" />
        <Select value={filters.fidelity} onChange={(v) => set("fidelity", v)} options={tax?.fidelities ?? []} placeholder="Any fidelity" />
        <Select value={filters.style} onChange={(v) => set("style", v)} options={tax?.styleTags ?? []} placeholder="Any style" />
        {activeFilters && (
          <Button variant="ghost" onClick={() => (setQ(""), setParams(new URLSearchParams({ kind }), { replace: true }))}>
            Clear
          </Button>
        )}
        <div className="ml-auto text-sm text-zinc-500">{loading ? "Loading…" : `${total} ${kind}s`}</div>
      </div>

      {!loading && items.length === 0 ? (
        activeFilters ? (
          <Empty title="Nothing matches">Try fewer filters or different words.</Empty>
        ) : (
          <Empty title="Your library is empty">
            <Link to="/add" className="font-medium text-indigo-600">Add websites or images</Link> to start building your reference library.
          </Empty>
        )
      ) : (
        <Grid items={items} kind={kind} />
      )}
      {items.length < total && (
        <div className="flex justify-center pt-2">
          <Button onClick={loadMore}>Load more</Button>
        </div>
      )}
    </div>
  );
}
