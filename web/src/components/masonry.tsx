import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { subscribeVideosPaused, videosPaused } from "../a11y";
import { Link } from "react-router";
import { fileUrl, type Item } from "../api";
import { useModal } from "../modal";
import { label } from "../taxonomy";
import { SaveMenu } from "./SaveMenu";
import { AppIcon, cx } from "./ui";

/** Name for a card's open button: what it is and where it is from. */
export function itemName(item: Pick<Item, "title" | "type" | "kind" | "sourceName">) {
  const what = item.title || (item.type ? label(item.type) : item.kind);
  return item.sourceName && item.sourceName !== what ? `${what}, ${item.sourceName}` : what;
}

/** Shape a card is shown at (height / width): long pages are cropped from the top. */
export function cardRatio(i: Item): number {
  const natural = i.width && i.height ? i.height / i.width : 0.75;
  const tags = i.tags ?? [];
  if (i.kind === "screen" && i.platform === "web") return tags.includes("desktop") ? Math.min(natural, 0.75) : Math.min(natural, 2.05);
  if (i.kind === "screen" && (i.platform === "ios" || i.platform === "android")) return Math.min(natural, 2.17);
  if (i.kind === "section" || i.kind === "component") return Math.min(Math.max(natural, 0.32), 1.4);
  return Math.min(Math.max(natural, 0.45), 1.9);
}

/** Columns that keep their own heights (recent.design's grid). Items go to the shortest column. */
export function Masonry<T>({
  items,
  ratio,
  render,
  aside,
  min = 260,
  gap = 12,
}: {
  items: T[];
  ratio: (t: T) => number;
  render: (t: T) => ReactNode;
  /** A card pinned to the top of the last column (like recent.design's jobs box). */
  aside?: ReactNode;
  min?: number;
  gap?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(4);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setCols(Math.max(1, Math.min(6, Math.floor((el.clientWidth + gap) / (min + gap)))));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [min, gap]);
  const columns: T[][] = Array.from({ length: cols }, () => []);
  const heights = new Array(cols).fill(0);
  // The aside takes room at the top of the last column.
  if (aside && cols > 1) heights[cols - 1] = 1.1;
  for (const it of items) {
    let c = 0;
    for (let k = 1; k < cols; k++) if (heights[k] < heights[c] - 0.02) c = k;
    columns[c].push(it);
    heights[c] += ratio(it) + 0.06;
  }
  return (
    <div ref={ref} className="flex items-start" style={{ gap }}>
      {columns.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col" style={{ gap }}>
          {aside && cols > 1 && i === cols - 1 && aside}
          {col.map(render)}
        </div>
      ))}
      {aside && cols === 1 && null}
    </div>
  );
}

const ArrowUpRight = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden>
    <path d="M5 11 11 5M6 5h5v5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Plays muted on a loop while on screen; a still poster otherwise. */
export function AutoVideo({ src, poster, className, controls }: { src: string; poster?: string | null; className?: string; controls?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  // "Pause videos" in the sidebar (and reduced motion) stops autoplay (WCAG 2.2.2).
  const paused = useSyncExternalStore(subscribeVideosPaused, videosPaused);
  useEffect(() => {
    const v = ref.current;
    if (!v || controls) return;
    if (paused) {
      v.pause();
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) v.play().catch(() => {});
        else v.pause();
      },
      { threshold: 0.25 },
    );
    io.observe(v);
    return () => io.disconnect();
  }, [controls, paused]);
  return (
    <video
      ref={ref}
      src={fileUrl(src)}
      poster={poster ? fileUrl(poster) : undefined}
      muted
      loop
      playsInline
      preload={controls ? "auto" : "metadata"}
      autoPlay={controls}
      controls={controls}
      aria-hidden={controls ? undefined : true}
      className={className}
    />
  );
}

export const clock = (s: number | null | undefined) => {
  if (!s) return "";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s % 60)).padStart(2, "0")}`;
};

/** recent.design card: the image (or video) with an avatar, an arrow and a badge on top. */
export function MasonryCard({ item, list, badge }: { item: Item; list?: string[]; badge?: ReactNode }) {
  const modal = useModal();
  const ratio = cardRatio(item);
  const [loaded, setLoaded] = useState(false);
  const href = item.pageUrl ?? item.sourceUrl ?? null;
  const hasVideo = !!item.videoUrl;
  const corner =
    badge ??
    (item.kind === "video" ? (
      clock(item.duration)
    ) : item.kind === "section" && hasVideo ? (
      <span className="inline-flex items-center gap-1">
        <svg width="8" height="9" viewBox="0 0 8 9" aria-hidden>
          <path d="M0 0l8 4.5L0 9z" fill="currentColor" />
        </svg>
        {clock(item.duration)}
      </span>
    ) : null);
  return (
    <div className="group relative">
      <div className="card-flat relative block w-full" style={{ paddingBottom: `${ratio * 100}%` }}>
        {hasVideo ? (
          <AutoVideo src={item.videoUrl!} poster={item.thumbUrl} className="absolute inset-0 h-full w-full object-cover object-top" />
        ) : (
          <img
            src={fileUrl(item.thumbUrl)}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            className={cx("absolute inset-0 h-full w-full object-cover object-top", !loaded && "skeleton")}
          />
        )}
        <span className="pointer-events-none absolute inset-0 rounded-[8px] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]" />
        <button
          type="button"
          onClick={() => modal.open(item.id, list)}
          aria-label={`Open ${itemName(item)}`}
          className="absolute inset-0 cursor-pointer rounded-[8px] focus-visible:outline-offset-[-3px]"
        />
      </div>
      {corner && (
        <span aria-hidden className="pointer-events-none absolute right-3 top-3 grid h-[26px] min-w-[26px] place-items-center rounded-full bg-black/45 px-2 text-[12px] tabular-nums text-white backdrop-blur-sm">
          {corner}
        </span>
      )}
      <div className="absolute left-3 top-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <SaveMenu itemId={item.id} variant="icon" />
      </div>
      {item.sourceName && (
        <Link
          to={`/app/${item.sourceId}`}
          title={item.sourceName}
          aria-label={item.sourceName}
          className="absolute bottom-3 left-3 rounded-full ring-2 ring-white/80 transition-transform hover:scale-105"
        >
          <AppIcon url={item.sourceIconUrl} name={item.sourceName} size={26} className="!rounded-full" />
        </Link>
      )}
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          title={`Open ${new URL(href).host}`}
          aria-label={`Open ${new URL(href).host} in a new tab`}
          className="absolute bottom-3 right-3 grid h-[26px] w-[26px] place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/50 backdrop-blur-sm transition-colors hover:bg-black/70"
        >
          <ArrowUpRight />
        </a>
      ) : (
        <button
          type="button"
          onClick={() => modal.open(item.id, list)}
          aria-hidden
          tabIndex={-1}
          className="absolute bottom-3 right-3 grid h-[26px] w-[26px] place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/50 backdrop-blur-sm hover:bg-black/70"
        >
          <ArrowUpRight />
        </button>
      )}
    </div>
  );
}

/** Masonry of library items, with ← → order kept for the viewer. */
export function ItemMasonry({ items, aside, min }: { items: Item[]; aside?: ReactNode; min?: number }) {
  const ids = items.map((i) => i.id);
  return <Masonry items={items} ratio={cardRatio} min={min} aside={aside} render={(i) => <MasonryCard key={i.id} item={i} list={ids} />} />;
}

/** One-line caption used under cards when a grid needs it. */
export function CardCaption({ item }: { item: Item }) {
  return (
    <div className="text-grey mt-1.5 truncate px-0.5 text-[12px]">
      {item.sourceName} · {label(item.type ?? item.designType ?? item.kind)}
    </div>
  );
}
