import { useState } from "react";
import { Link } from "react-router";
import { fileUrl, type App, type FlowSummary, type Item, type Preview, type SectionInfo } from "../api";
import { copyImage, useApi, useInView, usePaged } from "../hooks";
import { useModal } from "../modal";
import { label } from "../taxonomy";
import { ArrowRight, CopyIcon } from "./icons";
import { ItemMasonry, itemName } from "./masonry";
import { SaveMenu } from "./SaveMenu";
import { AppIcon, Tag, cx, toast } from "./ui";

/* ------------------------------------------------------------ framing */

const PHONE = 1179 / 2556; // iPhone 15 Pro portrait
const TABLET = 834 / 1194;
const DESKTOP = 16 / 10;

type Frameable = { width: number | null; height: number | null; platform?: string; tags?: string[] };

/** How a screen is framed in grids: device-shaped crop from the top, or its own shape if wider. */
export function frameOf(i: Frameable): { aspect: number; device: "phone" | "tablet" | "desktop" | "free" } {
  const natural = i.width && i.height ? i.width / i.height : PHONE;
  // Images from anywhere (uploads, Dribbble, Pinterest) keep their own shape, within limits.
  if (i.platform === "unknown") return { aspect: Math.min(1.8, Math.max(0.6, natural)), device: "free" };
  const tags = i.tags ?? [];
  const device: "phone" | "tablet" | "desktop" =
    tags.includes("desktop") || (i.platform === "web" && !tags.includes("mobile-web") && !tags.includes("tablet") && natural > 0.9)
      ? "desktop"
      : tags.includes("tablet")
        ? "tablet"
        : "phone";
  const target = device === "desktop" ? DESKTOP : device === "tablet" ? TABLET : PHONE;
  const tagged = tags.includes("desktop") || tags.includes("tablet") || tags.includes("mobile-web");
  // Known devices keep the device's shape (Mobbin-style uniform grid); only untagged odd shapes go free.
  if (natural > target * 1.08 && !tagged && i.platform === "web") return { aspect: natural, device: "free" };
  return { aspect: target, device };
}

const radiusFor = (device: string) => (device === "phone" ? "rounded-[18px]" : device === "tablet" ? "rounded-[16px]" : "rounded-xl");

function Img({ src, className, alt = "" }: { src: string | null | undefined; className?: string; alt?: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      src={fileUrl(src)}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      className={cx(className, !loaded && "skeleton")}
    />
  );
}

/** A transparent button over the whole card: one tab stop that opens the item (Enter or Space). */
function OpenButton({ item, onOpen, selected }: { item: Item; onOpen: () => void; selected?: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={selected === undefined ? `Open ${itemName(item)}` : `Select ${itemName(item)}`}
      aria-pressed={selected}
      className="absolute inset-0 cursor-zoom-in rounded-[inherit] focus-visible:outline-offset-[-3px]"
    />
  );
}

/* ------------------------------------------------------------ screens */

export function ScreenCard({
  item,
  list,
  showApp = true,
  showTags = true,
  caption,
  selected,
}: {
  item: Item;
  list?: string[];
  showApp?: boolean;
  showTags?: boolean;
  caption?: React.ReactNode;
  /** In select mode the card is a toggle: true / false is its pressed state. */
  selected?: boolean;
}) {
  const modal = useModal();
  const { aspect, device } = frameOf(item);
  const tags = (item.patterns?.length ? item.patterns : item.type ? [item.type] : []).slice(0, 2);
  // The design type is worth showing when it is not obvious from where the item lives.
  const obvious = (item.platform === "web" && item.designType === "website") || ((item.platform === "ios" || item.platform === "android") && item.designType === "app-screen");
  const designTag = item.designType && !obvious ? item.designType : null;
  const unsure = item.classification?.needsReview;
  return (
    <div className="group min-w-0">
      <div
        style={{ aspectRatio: String(aspect) }}
        className={cx(
          "relative block w-full cursor-zoom-in overflow-hidden border border-black/[0.07] bg-surface transition-shadow hover:shadow-[0_6px_24px_rgba(0,0,0,0.10)]",
          radiusFor(device),
          device === "free" ? "bg-surface" : "bg-white",
        )}
      >
        <Img src={item.thumbUrl} className={cx(device === "free" ? "h-full w-full object-contain" : "block w-full")} />
        <OpenButton item={item} onOpen={() => modal.open(item.id, list)} selected={selected} />
        <div className="absolute right-2 top-2 flex gap-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            type="button"
            title="Copy image"
            aria-label={`Copy image${item.title ? `: ${item.title}` : ""}`}
            onClick={async (e) => {
              e.stopPropagation();
              try {
                await copyImage(fileUrl(item.imageUrl ?? item.previewUrl));
                toast("Image copied");
              } catch {
                toast("Copy failed — try Download");
              }
            }}
            className="glass-chip grid h-8 w-8 place-items-center rounded-full text-ink"
          >
            <CopyIcon size={15} />
          </button>
          <SaveMenu itemId={item.id} variant="icon" />
        </div>
      </div>
      {(showTags || showApp || caption) && (
        <div className="mt-2.5 space-y-2 px-0.5">
          {caption}
          {showTags && (tags.length > 0 || designTag) && (
            <div className="flex flex-wrap items-center gap-1">
              {designTag && (
                <span className="inline-flex h-6 items-center whitespace-nowrap rounded-md bg-ink px-2 text-xs font-medium text-white">
                  {unsure && <span title="Unsure: confirm or correct it" className="mr-1.5 h-1.5 w-1.5 rounded-full bg-amber-400"><span className="sr-only">Unsure:</span></span>}
                  {label(designTag)}
                </span>
              )}
              {tags.map((t) => (
                <Tag key={t}>{label(t)}</Tag>
              ))}
            </div>
          )}
          {showApp && item.sourceName && (
            <Link to={`/app/${item.sourceId}`} className="flex min-w-0 items-center gap-2 text-[14px] font-medium hover:underline">
              <AppIcon url={item.sourceIconUrl} name={item.sourceName} size={22} />
              <span className="truncate">{item.sourceName}</span>
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

/** Screens in recent.design's masonry: each keeps its shape, long pages are cropped from the top. */
export function ScreenGrid({ items, device }: { items: Item[]; device?: "phone" | "desktop" | "auto"; showApp?: boolean }) {
  const mode =
    device && device !== "auto"
      ? device
      : items.filter((i) => frameOf(i).device === "desktop" || frameOf(i).device === "free").length > items.length / 2
        ? "desktop"
        : "phone";
  return <ItemMasonry items={items} min={mode === "desktop" ? 300 : 200} />;
}

/* ------------------------------------------------------------ UI elements */

/** A web page section: full-width crop shown like a mini page, with its measured layout. */
export function SectionCard({ item, list, showApp = true }: { item: Item; list?: string[]; showApp?: boolean }) {
  const modal = useModal();
  const info = (item.tokens as { section?: SectionInfo }).section;
  return (
    <div className="group min-w-0">
      <div
        className="tile relative aspect-[16/10] cursor-zoom-in overflow-hidden rounded-[22px] transition-[filter] hover:brightness-[0.98]"
      >
        <div className="absolute inset-0 flex items-center justify-center p-[5%]">
          <div className="max-h-full w-full overflow-hidden rounded-[10px] bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.08),0_8px_24px_-10px_rgba(0,0,0,0.22)]">
            <Img src={item.thumbUrl} className="block w-full" />
          </div>
        </div>
        <OpenButton item={item} onOpen={() => modal.open(item.id, list)} />
        <div className="absolute right-2.5 top-2.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <SaveMenu itemId={item.id} variant="icon" />
        </div>
      </div>
      <div className="mt-2.5 space-y-2 px-0.5">
        <div className="flex flex-wrap items-center gap-1">
          {item.type && <Tag>{label(item.type)}</Tag>}
          {info?.layout && info.layout !== "stack" && <Tag className="bg-transparent text-muted">{LAYOUT_LABEL[info.layout] ?? info.layout}</Tag>}
          {info?.background && (
            <span title={`Background ${info.background}`} className="ml-0.5 h-3.5 w-3.5 rounded-full ring-1 ring-black/10" style={{ background: info.background }} />
          )}
        </div>
        {showApp && item.sourceName && (
          <Link to={`/app/${item.sourceId}`} className="flex min-w-0 items-center gap-2 text-[14px] font-medium hover:underline">
            <AppIcon url={item.sourceIconUrl} name={item.sourceName} size={22} />
            <span className="truncate">{item.sourceName}</span>
          </Link>
        )}
      </div>
    </div>
  );
}

export const LAYOUT_LABEL: Record<string, string> = {
  grid: "Grid",
  split: "Split",
  centered: "Centered",
  "two-column": "2 columns",
  stack: "Stacked",
};

export function ElementCard({ item, list, showApp = true }: { item: Item; list?: string[]; showApp?: boolean }) {
  const modal = useModal();
  if (item.kind === "section") return <SectionCard item={item} list={list} showApp={showApp} />;
  const pt = item.width ? item.width / (item.scale || 1) : null;
  return (
    <div className="group min-w-0">
      <div
        className="tile relative flex aspect-[4/3] cursor-zoom-in items-center justify-center overflow-hidden rounded-[22px] p-6 transition-[filter] hover:brightness-[0.98]"
      >
        <Img src={item.thumbUrl} className="max-h-full max-w-full rounded-[4px] object-contain shadow-[0_1px_3px_rgba(0,0,0,0.06)]" />
        <OpenButton item={item} onOpen={() => modal.open(item.id, list)} />
        <div className="absolute right-2 top-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <SaveMenu itemId={item.id} variant="icon" />
        </div>
        {pt && (
          <span aria-hidden className="glass-chip pointer-events-none absolute bottom-2 left-2 rounded-full px-2 py-0.5 font-mono text-[10px] text-ink-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            {Math.round(pt)}×{Math.round((item.height ?? 0) / (item.scale || 1))}
          </span>
        )}
      </div>
      <div className="mt-2.5 space-y-2 px-0.5">
        <div className="flex flex-wrap gap-1">
          {item.type && <Tag>{label(item.type)}</Tag>}
        </div>
        {showApp && item.sourceName && (
          <Link to={`/app/${item.sourceId}`} className="flex min-w-0 items-center gap-2 text-[14px] font-medium hover:underline">
            <AppIcon url={item.sourceIconUrl} name={item.sourceName} size={22} />
            <span className="truncate">{item.sourceName}</span>
          </Link>
        )}
      </div>
    </div>
  );
}

export function ElementGrid({ items, showApp = true }: { items: Item[]; showApp?: boolean }) {
  const ids = items.map((i) => i.id);
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {items.map((i) => (
        <ElementCard key={i.id} item={i} list={ids} showApp={showApp} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ apps */

function PhoneThumb({ p, className }: { p: Preview; className?: string }) {
  return (
    <div
      style={{ aspectRatio: String(PHONE) }}
      className={cx("overflow-hidden rounded-[14px] border border-black/[0.07] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.06)]", className)}
    >
      <Img src={p.thumbUrl} className="block w-full" />
    </div>
  );
}

export function AppCard({ app }: { app: App }) {
  const first = app.previews[0];
  const web = first ? frameOf({ ...first, platform: app.platform }).device !== "phone" : app.platform === "web";
  return (
    <Link to={`/app/${app.id}`} className="group block min-w-0">
      <div
        className={cx(
          "tile relative overflow-hidden rounded-[28px] transition-[filter] group-hover:brightness-[0.98]",
          web ? "aspect-[16/11]" : "aspect-[4/3.3]",
        )}
      >
        {web ? (
          app.previews[0] && (
            <div className="absolute inset-x-[7%] top-[9%] bottom-0 overflow-hidden rounded-t-xl border border-b-0 border-black/[0.07] bg-white shadow-[0_2px_14px_rgba(0,0,0,0.07)]">
              <Img src={app.previews[0].thumbUrl} className="h-full w-full object-cover object-top" />
            </div>
          )
        ) : (
          <div className="absolute inset-0 flex items-center justify-center gap-[3.5%] px-[7%]">
            {app.previews.slice(0, 3).map((p) => (
              <PhoneThumb key={p.id} p={p} className="w-[29%] shrink-0" />
            ))}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center gap-3 px-0.5">
        <AppIcon url={app.iconUrl} name={app.name} size={40} />
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold tracking-[-0.01em]">{app.name}</div>
          <div className="truncate text-[13px] text-muted">{app.tagline || app.category || app.domain || `${app.screens} screens`}</div>
        </div>
      </div>
    </Link>
  );
}

export function AppGrid({ apps }: { apps: App[] }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
      {apps.map((a) => (
        <AppCard key={a.id} app={a} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ flows */

export function FlowCard({ flow, showApp = true }: { flow: FlowSummary; showApp?: boolean }) {
  const steps = flow.previews;
  const desktop = steps[0] && frameOf({ ...steps[0], platform: flow.platform }).device !== "phone";
  return (
    <Link to={`/flow/${flow.id}`} className="group block min-w-0">
      <div className="tile relative aspect-[16/10] overflow-hidden rounded-[28px] transition-[filter] group-hover:brightness-[0.98]">
        {desktop ? (
          <div className="absolute inset-0">
            {steps.slice(0, 2).map((p, i) => (
              <div
                key={p.id}
                style={{ left: `${8 + i * 30}%`, top: `${10 + i * 14}%`, zIndex: i }}
                className="absolute w-[58%] overflow-hidden rounded-lg border border-black/[0.07] bg-white shadow-[0_4px_18px_rgba(0,0,0,0.10)]"
              >
                <Img src={p.thumbUrl} className="aspect-[16/10] w-full object-cover object-top" />
              </div>
            ))}
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center gap-1.5 px-[6%]">
            {steps.slice(0, 3).map((p, i) => (
              <div key={p.id} className="flex w-[27%] shrink-0 items-center gap-1.5">
                {i > 0 && <ArrowRight size={14} className="-ml-1 shrink-0 text-faint" />}
                <PhoneThumb p={p} className="w-full" />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mt-3 px-0.5">
        <div className="truncate text-[15px] font-semibold tracking-[-0.01em]">{flow.name}</div>
        <div className="mt-1 flex min-w-0 items-center gap-2 text-[13px] text-muted">
          {showApp && (
            <>
              <AppIcon url={flow.sourceIconUrl} name={flow.sourceName} size={18} />
              <span className="truncate font-medium text-ink-2">{flow.sourceName}</span>
              <span>·</span>
            </>
          )}
          <span className="whitespace-nowrap">{flow.steps} screens</span>
          {flow.type && (
            <>
              <span>·</span>
              <span className="truncate">{label(flow.type)}</span>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}

export function FlowGrid({ flows, showApp = true }: { flows: FlowSummary[]; showApp?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
      {flows.map((f) => (
        <FlowCard key={f.id} flow={f} showApp={showApp} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ loading */

export function GridSkeleton({ kind = "phone", n = 10 }: { kind?: "phone" | "desktop" | "card"; n?: number }) {
  return (
    <div
      className={cx(
        "grid gap-x-5 gap-y-8",
        kind === "phone" ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5" : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
      )}
    >
      {Array.from({ length: n }, (_, i) => (
        <div key={i}>
          <div
            style={{ aspectRatio: kind === "phone" ? String(PHONE) : kind === "desktop" ? "1.6" : "1.33" }}
            className={cx("skeleton", kind === "phone" ? "rounded-[18px]" : "rounded-3xl")}
          />
          <div className="skeleton mt-3 h-4 w-2/3 rounded" />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ shared blocks */

/** 2×2 cover mosaic used by collections and projects. */
export function Mosaic({ urls, className }: { urls: string[]; className?: string }) {
  return (
    <div className={cx("tile grid aspect-[16/11] grid-cols-2 grid-rows-2 gap-1.5 overflow-hidden rounded-[28px] p-1.5", className)}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex min-h-0 items-center justify-center overflow-hidden rounded-[22px] bg-white/60 p-2.5 shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.05)]">
          {urls[i] && (
            <img
              src={fileUrl(urls[i])}
              alt=""
              loading="lazy"
              className="max-h-full max-w-full rounded-[6px] object-contain shadow-[0_0_0_0.5px_rgba(0,0,0,0.06)]"
            />
          )}
        </div>
      ))}
    </div>
  );
}

/** Infinite list of items from an /api/items path, rendered as screens or elements. */
export function PagedItems({ path, as, empty, showApp = true }: { path: string; as: "screens" | "elements"; empty?: React.ReactNode; showApp?: boolean }) {
  const paged = usePaged<{ total: number; items: Item[] }, Item>(path, (p) => ({ rows: p.items, total: p.total }));
  const sentinel = useInView(paged.more);
  return (
    <>
      {paged.rows.length === 0 && paged.loading && <GridSkeleton kind={as === "screens" ? "phone" : "card"} n={as === "screens" ? 10 : 6} />}
      {paged.rows.length === 0 && !paged.loading && empty}
      {paged.rows.length > 0 &&
        (as === "screens" ? <ScreenGrid items={paged.rows} showApp={showApp} /> : <ElementGrid items={paged.rows} showApp={showApp} />)}
      <div ref={sentinel} className="h-16" />
    </>
  );
}

/**
 * Mobbin-style explore cards: one card per section type with two stacked previews and a
 * count. Clicking opens that type's grid.
 */
export function SectionTypeExplore({ counts, query, onPick }: { counts: Record<string, number>; query: string; onPick: (type: string) => void }) {
  const types = SECTION_ORDER.filter((t) => counts[t]);
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
      {types.map((t) => (
        <SectionTypeCard key={t} type={t} count={counts[t]} query={query} onPick={onPick} />
      ))}
    </div>
  );
}

const SECTION_ORDER = [
  "navigation", "hero", "logo-cloud", "features", "feature-detail", "how-it-works", "stats", "testimonials", "social-proof",
  "pricing", "comparison", "faq", "cta", "newsletter", "integrations", "team", "blog-list", "contact", "content", "footer", "other",
];

function SectionTypeCard({ type, count, query, onPick }: { type: string; count: number; query: string; onPick: (t: string) => void }) {
  const { data } = useApi<{ items: Item[] }>(`/api/items${query}${query ? "&" : "?"}kind=section&type=${type}&limit=2`);
  const [a, b] = data?.items ?? [];
  return (
    <button onClick={() => onPick(type)} className="group block min-w-0 text-left">
      <div className="tile relative aspect-[16/10] overflow-hidden rounded-[28px] transition-[filter] group-hover:brightness-[0.98]">
        <div className="absolute inset-0 flex flex-col justify-center p-[6%]">
          {b && (
            <div className="relative ml-[12%] max-h-[42%] shrink-0 overflow-hidden rounded-[10px] bg-white opacity-90 shadow-[0_0_0_0.5px_rgba(0,0,0,0.08),0_6px_18px_-8px_rgba(0,0,0,0.2)]">
              <Img src={b.thumbUrl} className="block w-full" />
            </div>
          )}
          {a && (
            <div
              className={cx(
                "relative z-10 mr-[12%] max-h-[58%] shrink-0 overflow-hidden rounded-[10px] bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.08),0_12px_30px_-10px_rgba(0,0,0,0.3)]",
                b && "-mt-[5%]",
              )}
            >
              <Img src={a.thumbUrl} className="block w-full" />
            </div>
          )}
        </div>
      </div>
      <div className="mt-3 px-0.5">
        <div className="text-[16px] font-semibold tracking-[-0.01em]">{label(type)}</div>
        <div className="text-[14px] text-muted">
          {count} {count === 1 ? "section" : "sections"}
        </div>
      </div>
    </button>
  );
}
