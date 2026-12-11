import { Link, useSearchParams } from "react-router";
import { qs, type App, type Facets, type Item } from "../api";
import { ItemMasonry } from "../components/masonry";
import { PageHeader, Pill, PillBar } from "../components/Shell";
import { Button, Empty, SelectMenu, Spinner, AppIcon } from "../components/ui";
import { PlusIcon } from "../components/icons";
import { useApi, useInView, usePaged } from "../hooks";

/** Pill → which items it shows. Groups of design types, like recent.design's Web / Interface / Branding… */
type Group = { key: string; label: string; design?: string[]; kind?: string; type?: string; video?: boolean; tag?: string };

const DESIGN_GROUPS: Group[] = [
  { key: "all", label: "All" },
  { key: "web", label: "Web", design: ["website", "dashboard"] },
  { key: "apps", label: "Apps", design: ["app-screen"] },
  { key: "interface", label: "Interface", design: ["ui-kit", "wireframe"] },
  { key: "illustration", label: "Illustration", design: ["illustration", "3d-render"] },
  { key: "branding", label: "Branding", design: ["branding", "typography", "icon-set"] },
  { key: "posters", label: "Posters", design: ["poster"] },
  { key: "photo", label: "Photo", design: ["photo"] },
  { key: "motion", label: "Motion", kind: "video" },
];

const VIDEO_GROUPS: Group[] = [
  { key: "all", label: "All", video: true },
  { key: "intro", label: "Page load", kind: "video", type: "intro" },
  { key: "scroll-reveal", label: "Scroll reveal", kind: "video", type: "scroll-reveal" },
  { key: "hover", label: "Hover", kind: "video", type: "hover" },
  { key: "click", label: "Click", kind: "video", type: "click" },
  { key: "carousel", label: "Carousel", kind: "video", type: "carousel" },
  { key: "cursor", label: "Cursor", kind: "video", type: "cursor" },
  { key: "transition", label: "Page transition", kind: "video", type: "transition" },
  { key: "scroll", label: "Scroll-throughs", kind: "video", type: "scroll" },
  { key: "animations", label: "UI animations", kind: "video", type: "ui-interaction" },
  { key: "uploads", label: "Other uploads", kind: "video", type: "upload" },
  { key: "desktop", label: "Desktop", video: true, tag: "desktop" },
  { key: "mobile", label: "Mobile", video: true, tag: "mobile-web" },
];

/** Interaction kinds: saved UI animations first, then what the recorder films on websites. */
const INTERACTION_KINDS = ["ui-interaction", "intro", "scroll-reveal", "hover", "click", "carousel", "cursor", "transition"];
const INTERACTION_GROUPS: Group[] = [
  { key: "all", label: "All", kind: "video", type: INTERACTION_KINDS.join(",") },
  { key: "animations", label: "UI animations", kind: "video", type: "ui-interaction" },
  { key: "hover", label: "Hover", kind: "video", type: "hover" },
  { key: "click", label: "Click", kind: "video", type: "click" },
  { key: "intro", label: "Page load", kind: "video", type: "intro" },
  { key: "scroll-reveal", label: "Scroll reveal", kind: "video", type: "scroll-reveal" },
  { key: "carousel", label: "Carousel", kind: "video", type: "carousel" },
  { key: "cursor", label: "Cursor", kind: "video", type: "cursor" },
  { key: "transition", label: "Page transition", kind: "video", type: "transition" },
];

const ILLUSTRATION_GROUPS: Group[] = [
  { key: "all", label: "All", design: ["illustration", "3d-render", "poster", "icon-set"] },
  { key: "illustration", label: "Illustration", design: ["illustration"] },
  { key: "3d", label: "3D", design: ["3d-render"] },
  { key: "posters", label: "Posters & Graphics", design: ["poster"] },
  { key: "icons", label: "Icons", design: ["icon-set"] },
];

const COPY = {
  design: { title: "Design", subtitle: "Everything you saved: sites, apps, images and videos.", groups: DESIGN_GROUPS },
  videos: { title: "Videos", subtitle: "Interactions recorded on real sites (page loads, scroll reveals, hovers, clicks, carousels, cursor effects, page transitions) and clips you uploaded.", groups: VIDEO_GROUPS },
  illustrations: { title: "Illustrations", subtitle: "Illustrations, 3D, posters and icons.", groups: ILLUSTRATION_GROUPS },
  interactions: {
    title: "UI Interactions",
    subtitle: "Animations you saved or uploaded (videos and GIFs), and the hovers, clicks, page loads and reveals recorded on websites.",
    groups: INTERACTION_GROUPS,
  },
};
type Mode = keyof typeof COPY;

export default function DesignPage({ mode = "design" }: { mode?: Mode }) {
  const [sp, setSp] = useSearchParams();
  const { title, subtitle, groups } = COPY[mode];
  const { data: facets } = useApi<Facets>("/api/facets");
  const key = sp.get("show") ?? "all";
  const sort = sp.get("sort") ?? "latest";
  const g = groups.find((x) => x.key === key) ?? groups[0];

  const count = (x: Group) =>
    x.kind === "video" && x.type
      ? x.type.split(",").reduce((n, t) => n + (facets?.interaction?.[t] ?? 0), 0)
      : x.kind === "video" && !x.design
        ? (facets?.kind.video ?? 0)
        : x.design
          ? x.design.reduce((n, d) => n + (facets?.design[d] ?? 0), 0)
          : undefined;
  // Empty filters are hidden (before the counts arrive, all show).
  const visible = mode === "design" || mode === "interactions" ? groups.filter((x) => x.key === "all" || x.key === key || !facets || (count(x) ?? 1) > 0) : groups;

  const kind = g.kind ?? (mode === "videos" ? undefined : "screen,video");
  const path = `/api/items${qs({ kind, design: g.design?.join(","), type: g.type, video: g.video ? "1" : undefined, tag: g.tag, sort, limit: 36 })}`;
  const paged = usePaged<{ items: Item[]; total: number }, Item>(path, (p) => ({ rows: p.items, total: p.total }), 36);
  const sentinel = useInView(paged.more);
  const set = (patch: Record<string, string | null>) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
      return n;
    });

  return (
    <div className="pb-24">
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          mode === "interactions" ? (
            <Button variant="primary" onClick={() => window.dispatchEvent(new CustomEvent("open-add", { detail: { tab: "upload" } }))}>
              <PlusIcon size={15} /> Add animations
            </Button>
          ) : undefined
        }
      />
      <PillBar
        right={
          <SelectMenu
            value={sort}
            onChange={(v) => set({ sort: v === "latest" ? null : v })}
            options={[
              { value: "latest", label: "Recent" },
              { value: "quality", label: "Top rated" },
              { value: "oldest", label: "Oldest" },
            ]}
          />
        }
      >
        {visible.map((x) => (
          <Pill key={x.key} active={x.key === g.key} onClick={() => set({ show: x.key === "all" ? null : x.key })}>
            {x.label}
          </Pill>
        ))}
      </PillBar>

      <div className="pt-3">
        {paged.rows.length === 0 && !paged.loading && (
          <Empty
            title={mode === "videos" ? "No videos yet" : mode === "illustrations" ? "No illustrations yet" : mode === "interactions" ? "No UI interactions yet" : "Nothing here yet"}
            action={
              <Button variant="primary" size="lg" onClick={() => window.dispatchEvent(new Event("open-add"))}>
                <PlusIcon size={17} /> Add references
              </Button>
            }
          >
            {mode === "interactions"
              ? "Upload or drop videos and GIFs of UI animations, save them from Dribbble or any site with the browser extension, or capture a website to record its hovers, clicks and page loads."
              : mode === "videos"
              ? "Capture a website: we record a scroll-through at desktop and mobile size, and a clip of every section being used. Or upload your own video files."
              : mode === "illustrations"
                ? "Upload images or import them from Dribbble, Behance or Pinterest pages: illustrations, 3D and posters are sorted here automatically."
                : "Paste website URLs, upload screenshots, images or videos."}
          </Empty>
        )}
        {paged.rows.length === 0 && paged.loading && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="skeleton rounded-lg" style={{ aspectRatio: i % 3 ? "4/3" : "3/4" }} />
            ))}
          </div>
        )}
        {paged.rows.length > 0 && <ItemMasonry items={paged.rows} aside={mode === "design" && key === "all" ? <LatestSites /> : undefined} />}
        <div ref={sentinel} className="flex h-20 items-center justify-center">
          {paged.loading && paged.rows.length > 0 && <Spinner />}
        </div>
      </div>
    </div>
  );
}

/** The box at the top of the last column: the sites and apps added most recently. */
function LatestSites() {
  const { data } = useApi<{ apps: App[] }>("/api/apps?sort=latest&limit=7");
  if (!data?.apps.length) return null;
  return (
    <div className="rounded-lg bg-[#f6f6f6] p-4 pb-0">
      <div className="flex items-center justify-between">
        <span className="text-grey text-[13px]">Latest sites & apps</span>
        <button onClick={() => window.dispatchEvent(new Event("open-add"))} className="pill">
          Add
        </button>
      </div>
      <ul className="mt-3 space-y-[10px]">
        {data.apps.map((a) => (
          <li key={a.id}>
            <Link to={`/app/${a.id}`} className="flex items-center gap-3">
              <AppIcon url={a.iconUrl} name={a.name} size={36} />
              <span className="min-w-0 leading-[18px]">
                <span className="text-grey block truncate text-[13px]">{a.category ?? ({ web: "Website", ios: "iOS app", android: "Android app" } as Record<string, string>)[a.platform] ?? "Images"}</span>
                <span className="block truncate text-[13px]">{a.name}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/sites" className="text-grey -mx-4 mt-4 flex items-center justify-between border-t border-black/[0.06] px-4 py-3 text-[13px] hover:text-ink">
        See all
        <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
