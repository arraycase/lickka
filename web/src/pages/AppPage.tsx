import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, qs, type AppDetail, type Facets, type FlowSummary, type Item } from "../api";
import { AddDialog } from "../components/AddDialog";
import { ElementGrid, FlowGrid, GridSkeleton, ScreenCard, ScreenGrid, frameOf } from "../components/cards";
import { EditIcon, ExternalIcon, FlowIcon, MoreIcon, PlusIcon, TrashIcon } from "../components/icons";
import { TokenTable } from "../components/ItemModal";
import { useViewingPlatform } from "../components/SearchPalette";
import { AppIcon, Button, Dialog, Empty, IconButton, Menu, MenuItem, Segmented, SelectMenu, Spinner, Tabs, Tag, cx, fidelityLabel, toast } from "../components/ui";
import { useApi, useInView, usePaged } from "../hooks";
import { PLATFORM_LABEL, label, useTaxonomy } from "../taxonomy";

type AppTab = "screens" | "sections" | "ui-elements" | "flows" | "tokens";

export default function AppPage() {
  const { id, tab: tabParam } = useParams();
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { data, refresh } = useApi<AppDetail>(`/api/apps/${id}`);
  const tax = useTaxonomy();
  const sectionSlugs = new Set(tax?.uiElements.find((g) => g.group === "Page Sections")?.items.map((i) => i.slug) ?? []);
  useViewingPlatform(data?.app.platform);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const tab: AppTab = (["screens", "sections", "ui-elements", "flows", "tokens"] as AppTab[]).includes(tabParam as AppTab) ? (tabParam as AppTab) : "screens";
  const version = sp.get("version") ?? "";
  const devices = data?.devices ?? [];
  const device = sp.get("device") ?? (devices.length > 1 ? devices[0].device : "");
  const uiType = sp.get("type") ?? "";
  const { data: facets } = useApi<Facets>(`/api/facets${qs({ source: id, tag: device || undefined, version: version || undefined })}`);

  const setParam = (patch: Record<string, string | null>) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
      n.delete("item");
      return n;
    });

  if (!data)
    return (
      <div className="pt-10">
        <div className="flex items-center gap-5">
          <div className="skeleton h-20 w-20 rounded-[18px]" />
          <div className="space-y-2">
            <div className="skeleton h-7 w-48 rounded" />
            <div className="skeleton h-4 w-72 rounded" />
          </div>
        </div>
        <div className="mt-12">
          <GridSkeleton />
        </div>
      </div>
    );

  const { app } = data;
  const isWeb = app.platform === "web";
  const sectionBase = isWeb ? "/sites" : `/apps/${app.platform === "android" ? "android" : app.platform === "unknown" ? "other" : "ios"}`;
  const uiTypes = Object.entries(facets?.ui ?? {})
    .filter(([t]) => !isWeb || !sectionSlugs.has(t))
    .sort((a, b) => b[1] - a[1]);
  const sectionCount = Object.entries(facets?.ui ?? {}).reduce((n, [t, c]) => n + (sectionSlugs.has(t) ? c : 0), 0);
  const componentCount = Object.entries(facets?.ui ?? {}).reduce((n, [t, c]) => n + (isWeb && sectionSlugs.has(t) ? 0 : c), 0);

  return (
    <div className="pb-24">
      {/* ------------------------------------------------------ header */}
      <div className="pt-[21px]">
        <div className="mb-6 flex items-center gap-1.5 text-[13px] text-muted">
          <Link to={sectionBase} className="hover:text-ink">
            {isWeb ? "Sites" : "Apps"}
          </Link>
          {!isWeb && (
            <>
              <span>›</span>
              <Link to={sectionBase} className="hover:text-ink">
                {PLATFORM_LABEL[app.platform]}
              </Link>
            </>
          )}
          <span>›</span>
          <span className="text-ink">{app.name}</span>
        </div>
        <div className="flex flex-wrap items-start gap-6">
          <AppIcon url={app.iconUrl} name={app.name} size={56} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[16px] font-medium leading-tight ">{app.name}</h1>
            {app.tagline && <p className="text-grey mt-0.5 max-w-2xl text-[13px]">{app.tagline}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {app.category && <Tag onClick={() => navigate(`${sectionBase}?category=${encodeURIComponent(app.category!)}`)}>{app.category}</Tag>}
              <Tag>{PLATFORM_LABEL[app.platform] ?? app.platform}</Tag>
              <Tag>{fidelityLabel(app.fidelity)}</Tag>
              {app.url && (
                <a href={app.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-1 text-[13px] font-medium text-ink-2 hover:underline">
                  {app.domain ?? app.url}
                  <ExternalIcon size={14} />
                </a>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <PlusIcon size={17} /> {isWeb ? "Capture pages" : "Add screens"}
            </Button>
            <Menu
              width={220}
              trigger={() => (
                <IconButton label="More" className="glass">
                  <MoreIcon size={18} />
                </IconButton>
              )}
            >
              {(close) => (
                <>
                  <MenuItem icon={<EditIcon size={16} />} onClick={() => (setEditOpen(true), close())}>
                    Edit details
                  </MenuItem>
                  <MenuItem
                    danger
                    icon={<TrashIcon size={16} />}
                    onClick={async () => {
                      close();
                      if (!confirm(`Delete ${app.name} with all its screens, elements and flows?`)) return;
                      await api(`/api/apps/${app.id}`, { method: "DELETE" });
                      toast(`${app.name} deleted`);
                      navigate(sectionBase);
                    }}
                  >
                    Delete {isWeb ? "site" : "app"}
                  </MenuItem>
                </>
              )}
            </Menu>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------ tabs */}
      <div className="sticky top-[60px] z-20 mt-6 bg-white lg:top-0">
        <div className="no-scrollbar flex h-[44px] items-center gap-3 overflow-x-auto [&>*]:shrink-0">
          <Tabs
            value={tab}
            onChange={(t) => navigate(`/app/${app.id}${t === "screens" ? "" : "/" + t}${version ? `?version=${version}` : ""}`)}
            options={[
              { value: "screens", label: "Screens", count: app.screens },
              ...(isWeb ? [{ value: "sections" as AppTab, label: "Sections", count: sectionCount }] : []),
              { value: "ui-elements", label: "UI Elements", count: facets ? componentCount : app.elements },
              { value: "flows", label: "Flows", count: app.flowCount },
              ...(data.tokens ? [{ value: "tokens" as AppTab, label: "Design tokens" }] : []),
            ]}
          />
          <div className="ml-auto flex items-center gap-2">
            {devices.length > 1 && tab !== "flows" && tab !== "tokens" && (
              <Segmented
                value={device}
                onChange={(v) => setParam({ device: v })}
                options={devices.map((d) => ({
                  value: d.device,
                  label: d.device === "desktop" ? "Desktop" : d.device === "tablet" ? "Tablet" : "Mobile",
                }))}
              />
            )}
            {data.versions.length > 0 && tab !== "tokens" && (
              <SelectMenu
                value={version}
                onChange={(v) => setParam({ version: v || null })}
                options={[
                  { value: "", label: data.versions.length > 1 ? "All versions" : versionLabel(data.versions[0].version) },
                  ...(data.versions.length > 1 ? data.versions.map((v) => ({ value: v.version, label: versionLabel(v.version) })) : []),
                ]}
              />
            )}
          </div>
        </div>
      </div>

      <div className="pt-6">
        {tab === "screens" && <AppScreens appId={app.id} version={version} device={device} onFlowCreated={refresh} />}
        {tab === "ui-elements" && (
          <>
            {uiTypes.length > 1 && (
              <div className="no-scrollbar mb-6 flex gap-1.5 overflow-x-auto">
                <Tag active={!uiType} onClick={() => setParam({ type: null })}>
                  All
                </Tag>
                {uiTypes.map(([t, n]) => (
                  <Tag key={t} active={uiType === t} onClick={() => setParam({ type: uiType === t ? null : t })}>
                    {label(t)} <span className="ml-1 opacity-50">{n}</span>
                  </Tag>
                ))}
              </div>
            )}
            <AppElements appId={app.id} version={version} device={device} type={uiType} kind={isWeb ? "component" : "section,component"} />
          </>
        )}
        {tab === "sections" && <AppSections appId={app.id} version={version} device={device} />}
        {tab === "flows" && <AppFlows appId={app.id} />}
        {tab === "tokens" && data.tokens && (
          <div className="max-w-xl">
            <TokenTable tokens={data.tokens} open />
          </div>
        )}
      </div>

      <AddDialog open={addOpen} onClose={() => setAddOpen(false)} defaultApp={app} />
      <EditAppDialog open={editOpen} onClose={() => setEditOpen(false)} detail={data} onSaved={refresh} />
    </div>
  );
}

const versionLabel = (v: string) =>
  new Date(v + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function AppScreens({ appId, version, device, onFlowCreated }: { appId: string; version: string; device: string; onFlowCreated: () => void }) {
  const paged = usePaged<{ items: Item[]; total: number }, Item>(
    `/api/items${qs({ kind: "screen", source: appId, version, tag: device, sort: "oldest" })}`,
    (p) => ({ rows: p.items, total: p.total }),
    60,
  );
  const sentinel = useInView(paged.more);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [flowName, setFlowName] = useState("");
  const [flowType, setFlowType] = useState("");
  const tax = useTaxonomy();
  const navigate = useNavigate();

  if (!paged.rows.length && paged.loading) return <GridSkeleton />;
  if (!paged.rows.length) return <Empty title="No screens in this version" />;

  const desktop = paged.rows.filter((i) => frameOf(i).device !== "phone").length > paged.rows.length / 2;

  return (
    <>
      <div className="mb-5 flex items-center justify-between">
        <div className="text-[13px] text-muted">{paged.total} {paged.total === 1 ? "screen" : "screens"}</div>
        {!selecting ? (
          <Button size="sm" onClick={() => setSelecting(true)}>
            <FlowIcon size={16} /> Create flow
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => (setSelecting(false), setSelected([]))}>
            Cancel
          </Button>
        )}
      </div>
      {selecting ? (
        <div
          className={cx(
            "grid gap-x-5 gap-y-8",
            desktop ? "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6",
          )}
        >
          {paged.rows.map((i) => {
            const n = selected.indexOf(i.id);
            return (
              <div
                key={i.id}
                onClickCapture={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelected((s) => (s.includes(i.id) ? s.filter((x) => x !== i.id) : [...s, i.id]));
                }}
                className={cx("relative cursor-pointer rounded-[20px] transition", n >= 0 ? "ring-[3px] ring-ink ring-offset-2" : "opacity-80 hover:opacity-100")}
              >
                <ScreenCard item={i} showApp={false} showTags={false} selected={n >= 0} />
                {n >= 0 && (
                  <span aria-hidden className="absolute left-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-ink text-[13px] font-semibold text-white">{n + 1}</span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <ScreenGrid items={paged.rows} showApp={false} device={desktop ? "desktop" : "phone"} />
      )}
      <div ref={sentinel} className="flex h-16 items-center justify-center">
        {paged.loading && <Spinner />}
      </div>

      {selecting && (
        <div role="region" aria-label="Make a flow from selected screens" className="on-dark glass-dark anim-pop fixed bottom-6 left-1/2 z-40 flex w-[min(720px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-full p-2 pl-5">
          <span aria-live="polite" className="whitespace-nowrap text-[13px] font-medium">
            {selected.length} selected
          </span>
          <input
            aria-label="Flow name"
            value={flowName}
            onChange={(e) => setFlowName(e.target.value)}
            placeholder="Flow name"
            className="h-9 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-[13px] placeholder:text-white/50"
          />
          <select aria-label="Flow type" value={flowType} onChange={(e) => setFlowType(e.target.value)} className="h-9 max-w-40 rounded-full bg-white/10 px-3 text-[13px]">
            <option value="">Type…</option>
            {tax?.flowTypes.flatMap((g) => g.items).map((i) => (
              <option key={i.slug} value={i.slug} className="text-ink">
                {i.label}
              </option>
            ))}
          </select>
          <button
            disabled={selected.length < 2 || !flowName.trim()}
            onClick={async () => {
              const r = await api<{ id: string }>("/api/flows", {
                method: "POST",
                body: JSON.stringify({ name: flowName.trim(), type: flowType || null, itemIds: selected }),
              });
              toast("Flow created");
              onFlowCreated();
              navigate(`/flow/${r.id}`);
            }}
            className="h-9 rounded-full bg-white px-4 text-[13px] font-semibold text-ink disabled:opacity-40"
          >
            Save flow
          </button>
        </div>
      )}
    </>
  );
}

/**
 * The site's section library: every navigation, hero, pricing, footer… grouped by type,
 * each once (repeats on other pages are folded into the first copy).
 */
function AppSections({ appId, version, device }: { appId: string; version: string; device: string }) {
  const { data } = useApi<{ items: Item[] }>(`/api/items${qs({ kind: "section", source: appId, version, tag: device, sort: "position", limit: 200 })}`);
  if (!data) return <GridSkeleton kind="card" n={6} />;
  if (!data.items.length) return <Empty title="No sections">Capture a page of this site to split it into sections.</Empty>;
  const order = ["navigation", "hero", "logo-cloud", "features", "feature-detail", "how-it-works", "stats", "testimonials", "social-proof", "pricing", "comparison", "faq", "cta", "newsletter", "integrations", "team", "blog-list", "contact", "content", "footer"];
  const groups = new Map<string, Item[]>();
  for (const it of data.items) groups.set(it.type ?? "other", [...(groups.get(it.type ?? "other") ?? []), it]);
  const types = [...groups.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  return (
    <div className="space-y-12">
      <div className="no-scrollbar -mt-1 flex gap-1.5 overflow-x-auto">
        {types.map((t) => (
          <a key={t} href={`#sec-${t}`} className="pill-flat inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium">
            {label(t)} <span className="ml-1.5 opacity-45">{groups.get(t)!.length}</span>
          </a>
        ))}
      </div>
      {types.map((t) => (
        <section key={t} id={`sec-${t}`} className="scroll-mt-40">
          <h2 className="mb-4 text-[20px] font-semibold tracking-[-0.02em]">
            {label(t)} <span className="font-normal text-faint">{groups.get(t)!.length}</span>
          </h2>
          <ElementGrid items={groups.get(t)!} showApp={false} />
        </section>
      ))}
    </div>
  );
}

function AppElements({ appId, version, device, type, kind }: { appId: string; version: string; device: string; type: string; kind: string }) {
  const paged = usePaged<{ items: Item[]; total: number }, Item>(
    `/api/items${qs({ kind, source: appId, version, tag: device, type, sort: "position" })}`,
    (p) => ({ rows: p.items, total: p.total }),
  );
  const sentinel = useInView(paged.more);
  if (!paged.rows.length && paged.loading) return <GridSkeleton kind="card" n={6} />;
  if (!paged.rows.length) return <Empty title="No UI elements">To get UI elements from a website, tick “Also cut out UI elements” when you add it. Screenshots get them when Claude tagging is on.</Empty>;
  return (
    <>
      <ElementGrid items={paged.rows} showApp={false} />
      <div ref={sentinel} className="flex h-16 items-center justify-center">
        {paged.loading && <Spinner />}
      </div>
    </>
  );
}

function AppFlows({ appId }: { appId: string }) {
  const { data } = useApi<{ flows: FlowSummary[] }>(`/api/flows${qs({ source: appId, limit: 200 })}`);
  if (!data) return <GridSkeleton kind="card" n={3} />;
  if (!data.flows.length)
    return (
      <Empty title="No flows yet">
        Select screens on the Screens tab and choose “Create flow”, or capture several URLs (or upload several screenshots) with “Save as a flow”.
      </Empty>
    );
  return <FlowGrid flows={data.flows} showApp={false} />;
}

function EditAppDialog({ open, onClose, detail, onSaved }: { open: boolean; onClose: () => void; detail: AppDetail; onSaved: () => void }) {
  const tax = useTaxonomy();
  const { app } = detail;
  const [name, setName] = useState(app.name);
  const [tagline, setTagline] = useState(app.tagline ?? "");
  const [category, setCategory] = useState(app.category ?? "");
  const [platform, setPlatform] = useState(app.platform);
  const [icon, setIcon] = useState<File | null>(null);
  useEffect(() => {
    if (open) {
      setName(app.name);
      setTagline(app.tagline ?? "");
      setCategory(app.category ?? "");
      setPlatform(app.platform);
      setIcon(null);
    }
  }, [open]);
  const field = "h-10 w-full rounded-xl bg-surface px-3.5 text-[14px] focus:bg-white focus:ring-2 ring-ink/10";
  return (
    <Dialog open={open} onClose={onClose} width={520} labelledBy="edit-app-title">
      <form
        className="space-y-4 p-7"
        onSubmit={async (e) => {
          e.preventDefault();
          await api(`/api/apps/${app.id}`, { method: "PATCH", body: JSON.stringify({ name, tagline: tagline || null, category: category || null, platform }) });
          if (icon) {
            const fd = new FormData();
            fd.set("file", icon);
            await api(`/api/apps/${app.id}/icon`, { method: "POST", body: fd });
          }
          toast("Saved");
          onSaved();
          onClose();
        }}
      >
        <h2 id="edit-app-title" className="text-[20px] font-semibold tracking-tight">
          Edit details
        </h2>
        <div className="flex items-center gap-4">
          <AppIcon url={icon ? URL.createObjectURL(icon) : app.iconUrl} name={name} size={56} />
          <label className="cursor-pointer text-[13px] font-medium underline underline-offset-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
            Change icon
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => setIcon(e.target.files?.[0] ?? null)} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={field} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium">Tagline</span>
          <input value={tagline} onChange={(e) => setTagline(e.target.value)} className={field} placeholder="What is it, in a few words" />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium">Category</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
              <option value="">None</option>
              {tax?.categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium">Platform</span>
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} className={field}>
              {["ios", "android", "web", "unknown"].map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABEL[p]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary">Save</Button>
        </div>
      </form>
    </Dialog>
  );
}
