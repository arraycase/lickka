import { useEffect, useMemo, useState } from "react";
import { type Facets, type Group } from "../api";
import { label, useTaxonomy } from "../taxonomy";
import { CheckIcon, SearchIcon } from "./icons";
import { Button, Dialog, cx } from "./ui";

export type FilterKey = "category" | "pattern" | "element" | "type" | "flow" | "design" | "style";
export type Filters = Partial<Record<FilterKey, string[]>>;

const SECTIONS: Record<string, Array<{ key: FilterKey; title: string }>> = {
  apps: [{ key: "category", title: "Categories" }],
  screens: [
    { key: "design", title: "Type" },
    { key: "pattern", title: "Screens" },
    { key: "element", title: "UI Elements" },
    { key: "style", title: "Style" },
    { key: "category", title: "Categories" },
  ],
  sections: [
    { key: "type", title: "Sections" },
    { key: "category", title: "Categories" },
  ],
  "ui-elements": [
    { key: "type", title: "UI Elements" },
    { key: "category", title: "Categories" },
  ],
  flows: [
    { key: "flow", title: "Flows" },
    { key: "category", title: "Categories" },
  ],
};

export function FilterDialog({
  open,
  onClose,
  tab,
  facets,
  value,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  tab: string;
  facets: Facets | null;
  value: Filters;
  onApply: (f: Filters) => void;
}) {
  const tax = useTaxonomy();
  const sections = SECTIONS[tab] ?? SECTIONS.screens;
  const [active, setActive] = useState<FilterKey>(sections[0].key);
  const [draft, setDraft] = useState<Filters>(value);
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(value);
      setActive(sections[0].key);
      setQ("");
    }
  }, [open]);

  const groups: Group[] = useMemo(() => {
    if (!tax) return [];
    if (active === "category") return [{ group: "Categories", items: tax.categories.map((c) => ({ slug: c, label: c })) }];
    if (active === "pattern") return tax.screenPatterns;
    if (active === "flow") return tax.flowTypes;
    if (active === "design") return [{ group: "What it is", items: tax.designTypes }];
    if (active === "style")
      return [
        { group: "Visual style", items: tax.visualStyles.map((s) => ({ slug: s, label: label(s) })) },
        { group: "Colour", items: ["light", "dark", "colorful", "monochrome", "gradient", "pastel"].map((s) => ({ slug: s, label: label(s) })) },
      ];
    // Page sections have their own tab; UI Elements lists components only.
    return tab === "sections"
      ? tax.uiElements.filter((g) => g.group === "Page Sections")
      : tax.uiElements.filter((g) => g.group !== "Page Sections");
  }, [tax, active, tab]);

  const counts: Record<string, number> =
    (facets &&
      (active === "category"
        ? facets.category
        : active === "pattern"
          ? facets.pattern
          : active === "element"
            ? facets.element
            : active === "design"
              ? facets.design
              : active === "style"
                ? facets.style
            : active === "type"
              ? facets.ui
              : facets.flow)) ||
    {};

  const needle = q.trim().toLowerCase();
  const visible = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => (showAll || counts[i.slug]) && (!needle || i.label.toLowerCase().includes(needle))),
    }))
    .filter((g) => g.items.length);

  const selected = draft[active] ?? [];
  const toggle = (slug: string) =>
    setDraft((d) => {
      const cur = d[active] ?? [];
      return { ...d, [active]: cur.includes(slug) ? cur.filter((x) => x !== slug) : [...cur, slug] };
    });
  const total = Object.values(draft).reduce((n, v) => n + (v?.length ?? 0), 0);

  return (
    <Dialog open={open} onClose={onClose} width={880} labelledBy="filter-dialog-title">
      <div className="flex h-[min(640px,80vh)]">
        <div role="group" aria-labelledby="filter-dialog-title" className="w-52 shrink-0 space-y-0.5 border-r border-line p-3">
          <h2 id="filter-dialog-title" className="px-3 pb-3 pt-2 text-[17px] font-semibold tracking-tight">
            Filters
          </h2>
          {sections.map((s) => (
            <button
              type="button"
              key={s.key}
              aria-pressed={active === s.key}
              onClick={() => (setActive(s.key), setQ(""))}
              className={cx(
                "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[14px] font-medium",
                active === s.key ? "glass-thumb text-ink" : "text-muted hover:text-ink",
              )}
            >
              {s.title}
              {(draft[s.key]?.length ?? 0) > 0 && (
                <span aria-label={`${draft[s.key]!.length} selected`} className="grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1.5 text-[11px] text-white">{draft[s.key]!.length}</span>
              )}
            </button>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-3 border-b border-line px-5">
            <SearchIcon size={18} className="text-muted" />
            <input
              type="search"
              aria-label="Search filters"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search filters"
              className="h-14 flex-1 bg-transparent text-[14px] placeholder:text-faint"
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="accent-black" />
              Show empty
            </label>
          </div>
          <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
            {visible.length === 0 && (
              <div className="py-16 text-center text-sm text-muted">
                Nothing tagged here yet. {!showAll && "Tick “Show empty” to see the full list."}
              </div>
            )}
            {visible.map((g) => (
              <div key={g.group}>
                {groups.length > 1 && <div className="mb-2 text-xs font-semibold text-muted">{g.group}</div>}
                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 md:grid-cols-3">
                  {g.items.map((i) => {
                    const on = selected.includes(i.slug);
                    return (
                      <button
                        type="button"
                        key={i.slug}
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => toggle(i.slug)}
                        className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-black/[0.04]"
                      >
                        <span
                          aria-hidden
                          className={cx(
                            "grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] border",
                            on ? "border-ink bg-ink text-white" : "border-line-2 bg-white",
                          )}
                        >
                          {on && <CheckIcon size={13} strokeWidth={2.6} />}
                        </span>
                        <span className={cx("flex-1 truncate", on && "font-medium")}>{i.label}</span>
                        {counts[i.slug] ? <span className="text-xs tabular-nums text-faint">{counts[i.slug]}</span> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-line px-5 py-3">
            <Button variant="ghost" onClick={() => setDraft({})} disabled={!total}>
              Clear all
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onApply(draft);
                onClose();
              }}
            >
              Show results
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
