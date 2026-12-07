import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { qs, type App, type Facets, type FlowSummary, type Item } from "../api";
import { AppGrid, ElementGrid, FlowGrid, GridSkeleton, SectionTypeExplore } from "../components/cards";
import { ItemMasonry } from "../components/masonry";
import { PageHeader, Pill, PillBar } from "../components/Shell";
import { FilterDialog, type FilterKey, type Filters } from "../components/FilterDialog";
import { FilterIcon, PlusIcon } from "../components/icons";
import { Button, Chip, Empty, SelectMenu, Spinner } from "../components/ui";
import { useApi, useInView, usePaged } from "../hooks";
import { label, useTaxonomy } from "../taxonomy";

export type BrowseTab = "apps" | "screens" | "sections" | "ui-elements" | "flows";
const TABS: BrowseTab[] = ["apps", "screens", "sections", "ui-elements", "flows"];
const FILTER_KEYS: FilterKey[] = ["category", "design", "pattern", "element", "style", "type", "flow"];

export const openAdd = () => window.dispatchEvent(new Event("open-add"));

export default function Browse({ section }: { section: "apps" | "sites" }) {
  const params = useParams();
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [filterOpen, setFilterOpen] = useState(false);

  const platformParam = params.platform ?? "ios";
  const platform = section === "sites" ? "web" : platformParam === "android" ? "android" : platformParam === "other" ? "unknown" : "ios";
  const rawTab: BrowseTab = TABS.includes(params.tab as BrowseTab) ? (params.tab as BrowseTab) : "apps";
  // Page sections only exist for websites.
  const tab: BrowseTab = rawTab === "sections" && section !== "sites" ? "ui-elements" : rawTab;
  const base = section === "sites" ? "/sites" : `/apps/${platformParam}`;

  const filters: Filters = Object.fromEntries(
    FILTER_KEYS.map((k) => [k, (sp.get(k) ?? "").split(",").filter(Boolean)]).filter(([, v]) => v.length),
  );
  const q = sp.get("q") ?? "";
  const review = sp.get("review") === "1";
  const sort = sp.get("sort") ?? "latest";
  const device = section === "sites" ? (sp.get("device") ?? "desktop") : null;

  const { data: facets } = useApi<Facets>(`/api/facets${qs({ platform, tag: device ?? undefined })}`);
  const tax = useTaxonomy();
  const sectionSlugs = new Set(tax?.uiElements.find((g) => g.group === "Page Sections")?.items.map((i) => i.slug) ?? []);

  const setParam = (patch: Record<string, string | null>) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
      n.delete("item");
      return n;
    });

  const goTab = (t: BrowseTab) => {
    // Keep the query and categories when switching tabs; tab-specific filters don't carry over.
    const keep = new URLSearchParams();
    if (q) keep.set("q", q);
    if (filters.category) keep.set("category", filters.category.join(","));
    if (device && device !== "desktop") keep.set("device", device);
    const s = keep.toString();
    navigate(`${base}${t === "apps" ? "" : "/" + t}${s ? "?" + s : ""}`);
  };

  const applyFilters = (f: Filters) =>
    setParam(Object.fromEntries(FILTER_KEYS.map((k) => [k, f[k]?.length ? f[k]!.join(",") : null])));

  const join = (k: FilterKey) => filters[k]?.join(",");
  const deviceTag = device ?? undefined;

  const path =
    tab === "apps"
      ? `/api/apps${qs({ platform, category: join("category"), q, sort: sort === "quality" ? "latest" : sort })}`
      : tab === "screens"
        ? `/api/items${qs({ kind: "screen", platform, design: join("design"), pattern: join("pattern"), element: join("element"), style: join("style"), review: review ? "1" : undefined, category: join("category"), q, tag: deviceTag, sort })}`
        : tab === "sections"
          ? `/api/items${qs({ kind: "section", platform, type: join("type"), category: join("category"), q, tag: deviceTag, sort })}`
          : tab === "ui-elements"
            ? `/api/items${qs({ kind: section === "sites" ? "component" : "section,component", platform, type: join("type"), category: join("category"), q, tag: deviceTag, sort })}`
          : `/api/flows${qs({ platform, type: join("flow"), category: join("category"), q, tag: deviceTag })}`;

  // Sections with no type picked: explore cards per section type (Mobbin's category view).
  const exploring = tab === "sections" && !filters.type?.length && !q;
  const paged = usePaged<any, any>(exploring ? null : path, (p) =>
    tab === "apps" ? { rows: p.apps, total: p.total } : tab === "flows" ? { rows: p.flows, total: p.total } : { rows: p.items, total: p.total },
  );
  const sentinel = useInView(paged.more);

  const activeCount = Object.values(filters).reduce((n, v) => n + (v?.length ?? 0), 0);
  const hasOther = (facets?.platform.unknown ?? 0) > 0;
  const appsLabel = section === "sites" ? "Sites" : "Apps";

  return (
    <div>
      <PageHeader
        title={section === "sites" ? "Websites" : platform === "android" ? "Android Apps" : platform === "unknown" ? "Other images" : "iOS Apps"}
        subtitle={
          section === "sites"
            ? "Pages captured at desktop and mobile size, split into sections and elements."
            : platform === "unknown"
              ? "Images from uploads and imports."
              : "Screens, UI elements and flows."
        }
      />
      <PillBar
        right={
          <>
            {tab === "screens" && (facets?.review["needs-review"] ?? 0) > 0 && (
              <button
                onClick={() => setParam({ review: review ? null : "1" })}
                title="Images the classifier was unsure about. Confirm or correct them to teach it."
                data-active={review}
                className="pill"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                To review {facets!.review["needs-review"]}
              </button>
            )}
            <button onClick={() => setFilterOpen(true)} data-active={activeCount > 0} className={activeCount ? "pill" : "pill-outline"}>
              <FilterIcon size={14} />
              Filter{activeCount > 0 && ` ${activeCount}`}
            </button>
            {tab !== "flows" && (
              <SelectMenu
                value={sort}
                onChange={(v) => setParam({ sort: v === "latest" ? null : v })}
                options={
                  tab === "apps"
                    ? [
                        { value: "latest", label: "Recent" },
                        { value: "name", label: "Name" },
                        { value: "screens", label: "Most screens" },
                      ]
                    : [
                        { value: "latest", label: "Recent" },
                        { value: "quality", label: "Top rated" },
                        { value: "oldest", label: "Oldest" },
                      ]
                }
              />
            )}
          </>
        }
      >
        {(
          [
            { value: "apps", label: section === "sites" ? "Sites" : "Apps" },
            { value: "screens", label: section === "sites" ? "Pages" : "Screens" },
            ...(section === "sites" ? [{ value: "sections" as BrowseTab, label: "Sections" }] : []),
            { value: "ui-elements", label: "UI Elements" },
            { value: "flows", label: "Flows" },
          ] as Array<{ value: BrowseTab; label: string }>
        ).map((o) => (
          <Pill key={o.value} active={tab === o.value} onClick={() => goTab(o.value)}>
            {o.label}
          </Pill>
        ))}
        <span className="mx-1 h-4 w-px shrink-0 bg-black/10" />
        {section === "sites"
          ? (
              [
                { value: "desktop", label: "Desktop" },
                { value: "mobile-web", label: "Mobile" },
                { value: "tablet", label: "Tablet" },
              ] as const
            ).map((o) => (
              <Pill key={o.value} active={(device ?? "desktop") === o.value} onClick={() => setParam({ device: o.value === "desktop" ? null : o.value })}>
                {o.label}
              </Pill>
            ))
          : (
              [
                { value: "ios", label: "iOS" },
                { value: "android", label: "Android" },
                ...(hasOther ? [{ value: "other", label: "Other" }] : []),
              ] as Array<{ value: string; label: string }>
            ).map((o) => (
              <Pill key={o.value} active={(platformParam === "android" ? "android" : platformParam === "other" ? "other" : "ios") === o.value} onClick={() => navigate(`/apps/${o.value}${tab === "apps" ? "" : "/" + tab}`)}>
                {o.label}
              </Pill>
            ))}
      </PillBar>

      {/* ------------------------------------------------------ active filters */}
      {(activeCount > 0 || q || review) && (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          {q && <Chip onRemove={() => setParam({ q: null })}>“{q}”</Chip>}
          {review && <Chip onRemove={() => setParam({ review: null })}>Needs review</Chip>}
          {FILTER_KEYS.flatMap((k) =>
            (filters[k] ?? []).map((v) => (
              <Chip
                key={k + v}
                onRemove={() => setParam({ [k]: filters[k]!.filter((x) => x !== v).join(",") || null })}
              >
                {k === "category" ? v : label(v)}
              </Chip>
            )),
          )}
          <button onClick={() => setSp(new URLSearchParams(device && device !== "desktop" ? { device } : {}))} className="px-2 text-[13px] font-medium text-muted hover:text-ink">
            Clear all
          </button>
          {!paged.loading && <span className="ml-auto text-[13px] text-muted">{paged.total.toLocaleString()} results</span>}
        </div>
      )}

      {/* ------------------------------------------------------ results */}
      <div className="pb-24 pt-3">
        {exploring && facets && (
          <SectionTypeExplore
            counts={Object.fromEntries(Object.entries(facets.ui).filter(([k]) => sectionSlugs.has(k)))}
            query={qs({ platform, tag: deviceTag, category: join("category") })}
            onPick={(t) => setParam({ type: t })}
          />
        )}
        {exploring && facets && !Object.keys(facets.ui).some((k) => sectionSlugs.has(k)) && (
          <Empty title="No sections yet">Capture a website: each page is split into navigation, hero, features, pricing, footer and more.</Empty>
        )}
        {!exploring && paged.rows.length === 0 && paged.loading && (
          <GridSkeleton kind={tab === "screens" && platform !== "web" ? "phone" : tab === "screens" ? "desktop" : "card"} n={tab === "screens" ? 10 : 6} />
        )}
        {!exploring && paged.rows.length === 0 && !paged.loading && (
          activeCount || q ? (
            <Empty title="No results">Try fewer filters or a different search.</Empty>
          ) : (
            <Empty
              title={`No ${tab === "apps" ? appsLabel.toLowerCase() : tab === "ui-elements" ? "UI elements" : tab} here yet`}
              action={
                <Button variant="primary" size="lg" onClick={openAdd}>
                  <PlusIcon size={18} /> Add references
                </Button>
              }
            >
              {section === "sites"
                ? "Paste website URLs to capture full pages with their sections, components and design tokens."
                : platform === "android"
                  ? "Upload Android screenshots (or capture them from the emulator, coming next) to build this library."
                  : "Upload iPhone screenshots or import Dribbble / Pinterest references to start your library."}
            </Empty>
          )
        )}

        {paged.rows.length > 0 &&
          (tab === "apps" ? (
            <AppGrid apps={paged.rows as App[]} />
          ) : tab === "screens" || tab === "sections" ? (
            <ItemMasonry items={paged.rows as Item[]} min={platform !== "web" || device !== "desktop" ? 200 : 300} />
          ) : tab === "ui-elements" ? (
            <ElementGrid items={paged.rows as Item[]} />
          ) : (
            <FlowGrid flows={paged.rows as FlowSummary[]} />
          ))}

        <div ref={sentinel} className="flex h-20 items-center justify-center">
          {paged.loading && paged.rows.length > 0 && <Spinner />}
        </div>
      </div>

      <FilterDialog open={filterOpen} onClose={() => setFilterOpen(false)} tab={tab} facets={facets} value={filters} onApply={applyFilters} />
    </div>
  );
}
