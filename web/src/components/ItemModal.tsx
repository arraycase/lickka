import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, fileUrl, type Item, type ItemDetail, type SectionInfo } from "../api";
import { copy, copyImage, useApi, useKey } from "../hooks";
import { useOverlay } from "../a11y";
import { useModal } from "../modal";
import { PLATFORM_LABEL, label } from "../taxonomy";
import { frameOf } from "./cards";
import { AutoVideo, clock } from "./masonry";
import {
  ChevronLeft,
  ChevronRight,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ExternalIcon,
  FlowIcon,
  GlobeIcon,
  MoreIcon,
  RefreshIcon,
  TrashIcon,
} from "./icons";
import { DesignPanel } from "./DesignPanel";
import { SaveMenu } from "./SaveMenu";
import { AppIcon, CodeBlock, IconButton, Menu, MenuItem, Segmented, Swatches, Tag, cx, fidelityLabel, toast } from "./ui";


export function ItemModal() {
  const [params] = useSearchParams();
  const id = params.get("item");
  const highlight = params.get("hl");
  const modal = useModal();
  const list = modal.list();
  const index = id ? list.indexOf(id) : -1;
  const prev = index > 0 ? list[index - 1] : null;
  const next = index >= 0 && index < list.length - 1 ? list[index + 1] : null;

  const shell = useRef<HTMLDivElement>(null);
  // Not a modal trap: the sidebar stays usable beside it. The page behind it is inert.
  useOverlay(shell, Boolean(id), { onEscape: () => modal.close(), modal: false });
  // Previous / Next swap the whole body, so keep focus in the viewer rather than losing it.
  useEffect(() => {
    const t = setTimeout(() => {
      const el = shell.current;
      if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [id]);
  useKey("ArrowLeft", () => prev && modal.open(prev), Boolean(id && prev));
  useKey("ArrowRight", () => next && modal.open(next), Boolean(id && next));

  useEffect(() => {
    if (!id) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [Boolean(id)]);

  if (!id) return null;
  // recent.design item page: the sidebar stays, the item fills the rest of the window.
  return (
    <div
      ref={shell}
      role="dialog"
      aria-label="Item details"
      className="anim-fade fixed inset-0 z-40 flex flex-col overflow-y-auto bg-white focus:outline-none lg:left-[252px] lg:flex-row lg:overflow-hidden"
    >
      <ModalBody
        key={id}
        id={id}
        highlight={highlight}
        nav={{ prev: prev ? () => modal.open(prev) : null, next: next ? () => modal.open(next) : null, position: index >= 0 ? `${index + 1} / ${list.length}` : null }}
      />
    </div>
  );
}

type Nav = { prev: (() => void) | null; next: (() => void) | null; position: string | null };
type Stage = "image" | "sections" | "components" | "video";

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const RoundBtn = ({ label: l, onClick, children, href }: { label: string; onClick?: () => void; children: React.ReactNode; href?: string }) =>
  href ? (
    <a href={href} target="_blank" rel="noreferrer" title={l} aria-label={`${l} (opens in a new tab)`} className="grid h-8 w-8 place-items-center rounded-full bg-black/[0.063] text-ink-2 hover:bg-black/[0.1] hover:text-ink">
      {children}
    </a>
  ) : (
    <button type="button" onClick={onClick} title={l} aria-label={l.replace(/ \(.*\)$/, "")} className="grid h-8 w-8 place-items-center rounded-full bg-black/[0.063] text-ink-2 hover:bg-black/[0.1] hover:text-ink">
      {children}
    </button>
  );

function ModalBody({ id, highlight, nav }: { id: string; highlight: string | null; nav: Nav }) {
  const { data, refresh } = useApi<ItemDetail>(`/api/items/${id}`);
  const { data: similar } = useApi<Item[]>(`/api/items/${id}/similar?limit=6`);
  const [stage, setStage] = useState<Stage | null>(null);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [fit, setFit] = useState<"fit" | "actual">("fit");
  const [hlType, setHlType] = useState<string | null>(null);
  const modal = useModal();
  const navigate = useNavigate();

  if (!data)
    return (
      <>
        <div className="w-full shrink-0 lg:w-[340px]" />
        <div className="stage skeleton flex-1" />
      </>
    );

  const { item, source, capture, parent, sections, components } = data;
  const videos = data.videos ?? [];
  const isScreen = item.kind === "screen";
  const hasVideo = !!item.videoUrl || videos.length > 0;
  const mode: Stage = stage ?? (hasVideo && item.kind !== "screen" ? "video" : "image");
  const playing = item.videoUrl ? item : videos.find((v) => v.id === videoId) ?? videos[0];
  const overlay = mode === "sections" || mode === "components" ? mode : "none";
  const frame = frameOf(item);
  const tall = isScreen && frame.device !== "phone" && item.width && item.height && item.height / item.width > 0.8;
  const boxes: Item[] =
    overlay === "sections"
      ? sections
      : overlay === "components"
        ? components
        : hlType
          ? components.filter((c) => c.type === hlType)
          : highlight
            ? [...sections, ...components].filter((c) => c.id === highlight)
            : [];

  const ptW = item.width ? item.width / (item.scale || 1) : null;
  const ptH = item.height ? item.height / (item.scale || 1) : null;
  const elements = isScreen ? item.elements : [];
  const componentTypes = new Set(components.map((c) => c.type));
  const interaction = (item.tokens as { interaction?: { did?: string[] } }).interaction;
  const measured = item.classification?.measured ?? [];
  const visualStyles = item.styleTags.filter((t) => !["light", "dark", "colorful", "monochrome"].includes(t));
  const colourWords = item.styleTags.filter((t) => ["light", "dark", "colorful", "monochrome", "gradient", "pastel"].includes(t));
  const kindLabel =
    item.kind === "video"
      ? ({ scroll: "Scroll-through", intro: "Page load", "scroll-reveal": "Scroll reveal", hover: "Hover", click: "Click", carousel: "Carousel", cursor: "Cursor", transition: "Page transition", "ui-interaction": "UI animation", upload: "Uploaded clip" } as Record<string, string>)[item.type ?? ""] ?? "Video"
      : item.kind === "screen"
        ? label(item.designType ?? (item.platform === "web" ? "website" : "app-screen"))
        : `${item.kind === "section" ? "Section" : "Element"} · ${label(item.type) || "—"}`;
  const device = capture?.device ?? (item.tags.includes("desktop") ? "Desktop" : item.tags.includes("mobile-web") ? "Mobile" : null);

  const goFilter = (param: "pattern" | "element", value: string) => {
    modal.close();
    const section = item.platform === "web" ? "/sites" : `/apps/${item.platform === "android" ? "android" : "ios"}`;
    navigate(`${section}/screens?${param}=${encodeURIComponent(value)}`);
  };

  const facts: Array<[string, React.ReactNode]> = [
    ["Source", <Link to={`/app/${source.id}`} onClick={() => modal.close()} className="hover:underline">{source.name}</Link>],
    ...(item.pageUrl ? ([["Page", <a href={item.pageUrl} target="_blank" rel="noreferrer" className="hover:underline">{new URL(item.pageUrl).pathname || "/"}</a>]] as Array<[string, React.ReactNode]>) : []),
    ["Platform", PLATFORM_LABEL[item.platform] ?? item.platform],
    ...(device ? ([["Device", device]] as Array<[string, React.ReactNode]>) : []),
    ...(source.category ? ([["Category", source.category]] as Array<[string, React.ReactNode]>) : []),
    ...(colourWords.length ? ([["Color", <StackList items={colourWords.map(label)} />]] as Array<[string, React.ReactNode]>) : []),
    ...(visualStyles.length ? ([["Style", <StackList items={visualStyles.map(label)} />]] as Array<[string, React.ReactNode]>) : []),
    ...(item.designType && item.kind === "screen" ? ([["Type", label(item.designType)]] as Array<[string, React.ReactNode]>) : []),
    ...(interaction?.did?.length
      ? ([["Interaction", <StackList items={[...new Set(interaction.did.map((d) => ({ hover: "Hover effect", tab: "Tabs", open: "Opens", next: "Carousel", cursor: "Cursor effect", back: "Back" } as Record<string, string>)[d.split(":")[0]] ?? d))]} />]] as Array<[string, React.ReactNode]>)
      : []),
    ...(item.duration ? ([["Duration", clock(item.duration)]] as Array<[string, React.ReactNode]>) : []),
    ...(ptW && ptH ? ([["Size", `${Math.round(ptW)} × ${Math.round(ptH)}${item.scale !== 1 ? ` @${item.scale}x` : ""}`]] as Array<[string, React.ReactNode]>) : []),
    ["Saved as", fidelityLabel(item.fidelity)],
  ];

  return (
    <>
      {/* ---------------------------------------------------- info column */}
      <section aria-label="Details" className="order-2 flex w-full shrink-0 flex-col px-5 lg:order-1 lg:min-h-0 lg:w-[340px] lg:overflow-y-auto lg:pl-0 lg:pr-5">
        <div className="sticky top-0 z-10 -mx-5 flex h-[60px] shrink-0 items-center gap-1.5 bg-white px-5 lg:-ml-0 lg:pl-0">
          <RoundBtn label="Close (Esc)" onClick={() => modal.close()}>
            <CloseIcon size={16} />
          </RoundBtn>
          {(nav.prev || nav.next) && (
            <>
              <RoundBtn label="Previous (←)" onClick={() => nav.prev?.()}>
                <ChevronLeft size={16} />
              </RoundBtn>
              <RoundBtn label="Next (→)" onClick={() => nav.next?.()}>
                <ChevronRight size={16} />
              </RoundBtn>
              {nav.position && <span className="text-faint ml-1 text-[12px] tabular-nums">{nav.position}</span>}
            </>
          )}
          <div className="ml-auto">
            <SaveMenu itemId={item.id} saved={data.collections.map((c) => c.id)} onSaved={refresh} variant="icon" />
          </div>
        </div>

        <div className="flex flex-col items-center pt-2 text-center">
          <Link to={`/app/${source.id}`} onClick={() => modal.close()} aria-label={source.name}>
            <AppIcon url={source.iconUrl ?? item.sourceIconUrl} name={source.name} size={48} className="!rounded-full" />
          </Link>
          <div className="text-grey mt-3 text-[15px] leading-tight">{kindLabel}</div>
          <div className="mt-0.5 text-[15px] font-medium leading-tight">{item.kind === "screen" ? source.name : item.title && item.title !== item.type ? item.title : source.name}</div>
          {item.description && <p className="mt-3 text-[13px] leading-[18px]">{item.description}</p>}
          {!item.description && item.kind === "screen" && item.title && item.title !== source.name && <p className="mt-3 text-[13px] leading-[18px]">{item.title}</p>}
          <div className="text-grey mt-3 text-[13px]">{ago(item.createdAt)}</div>
          <div className="mt-4 flex items-center gap-1.5">
            <RoundBtn
              label="Copy image"
              onClick={async () => {
                try {
                  await copyImage(fileUrl(item.imageUrl ?? item.previewUrl));
                  toast("Image copied");
                } catch {
                  toast("Copy failed — try Download");
                }
              }}
            >
              <CopyIcon size={15} />
            </RoundBtn>
            <RoundBtn label={playing && mode === "video" ? "Download video" : "Download original"} href={fileUrl(playing && mode === "video" ? playing.videoUrl : item.imageUrl)}>
              <DownloadIcon size={15} />
            </RoundBtn>
            {item.pageUrl && (
              <RoundBtn label="Open page" href={item.pageUrl}>
                <ExternalIcon size={15} />
              </RoundBtn>
            )}
            <Menu
              width={230}
              trigger={() => (
                <span className="grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-black/[0.063] text-ink-2 hover:bg-black/[0.1]">
                  <MoreIcon size={15} />
                </span>
              )}
            >
              {(close) => (
                <>
                  <MenuItem icon={<CopyIcon size={16} />} onClick={() => (copy(item.id), toast("ID copied — use it with the MCP get_design tool"), close())}>
                    Copy ID (for agents)
                  </MenuItem>
                  {isScreen && item.platform === "web" && item.pageUrl && (
                    <MenuItem
                      icon={<PlayIcon />}
                      onClick={async () => {
                        close();
                        await api(`/api/items/${item.id}/record`, { method: "POST" });
                        toast("Recording queued: scroll-through and section clips");
                      }}
                    >
                      {videos.length ? "Record videos again" : "Record videos"}
                    </MenuItem>
                  )}
                  {item.kind === "video" && (item.type === "ui-interaction" || item.type === "upload") && (
                    <MenuItem
                      icon={<PlayIcon />}
                      onClick={async () => {
                        close();
                        const next = item.type === "ui-interaction" ? "upload" : "ui-interaction";
                        await api(`/api/items/${item.id}`, { method: "PATCH", body: JSON.stringify({ type: next }) });
                        refresh();
                        toast(next === "ui-interaction" ? "Added to UI Interactions" : "Removed from UI Interactions (still under Videos)");
                      }}
                    >
                      {item.type === "ui-interaction" ? "Remove from UI Interactions" : "Add to UI Interactions"}
                    </MenuItem>
                  )}
                  {isScreen && (
                    <MenuItem
                      icon={<RefreshIcon size={16} />}
                      onClick={async () => {
                        close();
                        await api(`/api/items/${item.id}/retag`, { method: "POST" });
                        toast("Re-tagging queued");
                      }}
                    >
                      Re-tag with Claude
                    </MenuItem>
                  )}
                  <MenuItem
                    danger
                    icon={<TrashIcon size={16} />}
                    onClick={async () => {
                      close();
                      if (!confirm(isScreen ? "Delete this screen and its sections/components?" : "Delete this item?")) return;
                      await api(`/api/items/${item.id}`, { method: "DELETE" });
                      toast("Deleted");
                      modal.close();
                    }}
                  >
                    Delete
                  </MenuItem>
                </>
              )}
            </Menu>
          </div>
        </div>

        <dl className="mt-6">
          {facts.map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-4 border-t border-black/[0.08] py-[7px] text-[13px] leading-[18px] first:border-0">
              <dt className="text-grey shrink-0">{k}</dt>
              <dd className="min-w-0 break-words text-right">{v}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 space-y-6 pb-10">
          {(isScreen || item.kind === "video") && <DesignPanel item={item} onChange={refresh} />}

          {isScreen && item.patterns.length > 0 && (
            <Field title="Screen patterns">
              <div className="flex flex-wrap gap-1.5">
                {item.patterns.map((p) => (
                  <Tag key={p} onClick={() => goFilter("pattern", p)}>
                    {label(p)}
                  </Tag>
                ))}
              </div>
            </Field>
          )}
          {elements.length > 0 && (
            <Field title="UI elements" hint={componentTypes.size ? "Click to highlight" : undefined}>
              <div className="flex flex-wrap gap-1.5">
                {elements.map((e) => (
                  <Tag
                    key={e}
                    active={hlType === e}
                    onClick={() => {
                      if (componentTypes.has(e)) {
                        setStage("image");
                        setHlType(hlType === e ? null : e);
                      } else goFilter("element", e);
                    }}
                  >
                    {label(e)}
                  </Tag>
                ))}
              </div>
            </Field>
          )}

          {item.kind === "section" && (item.tokens as { section?: SectionInfo }).section && (
            <SectionFacts info={(item.tokens as { section: SectionInfo }).section} />
          )}

          {data.appearsOn.length > 1 && (
            <Field title={`Same ${item.kind === "section" ? "section" : "element"} on ${data.appearsOn.length} pages`}>
              <div>
                {data.appearsOn.map((a) => (
                  <button
                    key={a.itemId}
                    onClick={() => modal.open(a.screenId)}
                    className={cx("flex w-full items-center gap-2 border-t border-black/[0.08] py-[7px] text-left text-[13px] first:border-0 hover:text-ink", a.itemId === item.id ? "text-ink" : "text-grey")}
                  >
                    <GlobeIcon size={14} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{a.pageUrl ? new URL(a.pageUrl).pathname : a.title}</span>
                    {a.itemId === data.canonicalId && <span className="text-[11px] text-faint">first seen</span>}
                  </button>
                ))}
              </div>
            </Field>
          )}

          {data.flows.length > 0 && (
            <Field title="In flows">
              <div>
                {data.flows.map((f) => (
                  <Link key={f.id} to={`/flow/${f.id}`} onClick={() => modal.close()} className="flex items-center gap-2 border-t border-black/[0.08] py-[7px] text-[13px] first:border-0 hover:underline">
                    <FlowIcon size={15} className="text-muted" />
                    <span className="flex-1 truncate">{f.name}</span>
                    <span className="text-grey text-xs">Step {f.position + 1}</span>
                  </Link>
                ))}
              </div>
            </Field>
          )}

          {item.colors.length > 0 && (
            <Field title="Colors">
              <div className="pb-3">
                <Swatches colors={item.colors} size="lg" />
              </div>
            </Field>
          )}

          <Spec item={item} />

          {item.html && (
            <details className="group">
              <summary className="text-grey cursor-pointer list-none text-[13px] hover:text-ink">
                <span className="group-open:hidden">Show HTML ▸</span>
                <span className="hidden group-open:inline">Hide HTML ▾</span>
              </summary>
              <div className="mt-2">
                <CodeBlock code={item.html} lang="HTML" />
              </div>
            </details>
          )}

          {similar && similar.length > 0 && (
            <Field title="Similar">
              <div className="grid grid-cols-3 gap-2">
                {similar.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => modal.open(s.id, similar.map((x) => x.id))}
                    aria-label={`Open similar: ${s.title || s.sourceName || "item"}`}
                    className="card-flat"
                    style={{ aspectRatio: String(Math.max(frameOf(s).aspect, 0.46)) }}
                    title={s.sourceName}
                  >
                    <img src={fileUrl(s.thumbUrl)} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                  </button>
                ))}
              </div>
            </Field>
          )}
          {item.status !== "enriched" && measured.length >= 0 && (
            <div className="text-faint text-[12px]">
              {item.status === "skipped" ? "Not tagged by Claude (no API key) — tags come from the page structure." : `Tagging: ${item.status}`}
            </div>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------- stage */}
      <div className="stage relative order-1 flex h-[60vh] min-w-0 shrink-0 flex-col lg:order-2 lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
        <div className="flex h-[60px] shrink-0 items-center gap-2 px-4">
          <button type="button" onClick={() => modal.close()} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-ink lg:hidden">
            <CloseIcon size={16} />
          </button>
          <div role="group" aria-label="View" className="no-scrollbar flex items-center gap-2 overflow-x-auto">
            {(sections.length > 0 || components.length > 0 || hasVideo) && item.kind !== "video" && (
              <>
                <button className="pill" data-active={mode === "image"} aria-pressed={mode === "image"} onClick={() => (setStage("image"), setHlType(null))}>
                  {isScreen ? "Page" : "Image"}
                </button>
                {item.videoUrl && (
                  <button className="pill" data-active={mode === "video"} aria-pressed={mode === "video"} onClick={() => setStage("video")}>
                    <span aria-hidden>▶</span> Interaction {clock(item.duration)}
                  </button>
                )}
                {videos.map((v) => (
                  <button key={v.id} className="pill" data-active={mode === "video" && playing?.id === v.id} aria-pressed={mode === "video" && playing?.id === v.id} onClick={() => (setStage("video"), setVideoId(v.id))}>
                    <span aria-hidden>▶</span> Scroll-through {clock(v.duration)}
                  </button>
                ))}
                {sections.length > 0 && (
                  <button className="pill" data-active={mode === "sections"} aria-pressed={mode === "sections"} onClick={() => (setStage("sections"), setHlType(null))}>
                    Sections {sections.length}
                  </button>
                )}
                {components.length > 0 && (
                  <button className="pill" data-active={mode === "components"} aria-pressed={mode === "components"} onClick={() => (setStage("components"), setHlType(null))}>
                    Components {components.length}
                  </button>
                )}
              </>
            )}
            {parent && (
              <button onClick={() => modal.open(parent.id)} className="pill-outline">
                <ChevronLeft size={13} /> View in page
              </button>
            )}
          </div>
          {isScreen && mode !== "video" && (
            <div role="group" aria-label="Zoom" className="ml-auto flex items-center gap-2">
              <button className="pill" data-active={fit === "fit"} aria-pressed={fit === "fit"} onClick={() => setFit("fit")}>
                {tall ? "Fit width" : "Fit"}
              </button>
              <button className="pill" data-active={fit === "actual"} aria-pressed={fit === "actual"} onClick={() => setFit("actual")}>
                1×
              </button>
            </div>
          )}
        </div>

        {mode === "video" && playing?.videoUrl ? (
          <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-10 lg:px-16">
            <AutoVideo key={playing.id} src={playing.videoUrl} poster={playing.previewUrl} controls className="max-h-full max-w-full bg-black/5" />
          </div>
        ) : (
          <div className={cx("min-h-0 flex-1 overflow-auto px-6 pb-10 lg:px-16", !isScreen ? "flex items-center justify-center" : "pt-6")}>
            <div
              className={cx("relative mx-auto", isScreen && frame.device === "phone" && fit === "fit" && "h-full")}
              style={
                isScreen
                  ? fit === "actual"
                    ? { width: ptW ?? undefined }
                    : frame.device === "phone"
                      ? { aspectRatio: item.width && item.height ? `${item.width}/${item.height}` : undefined, maxWidth: "100%" }
                      : { maxWidth: Math.min(Math.max(ptW ?? 0, 900), 1100) }
                  : undefined
              }
            >
              <div className="relative" style={!isScreen ? { width: ptW ? Math.min(ptW * (ptW < 360 ? 2 : 1), 1000) : undefined, maxWidth: "100%" } : { height: "100%" }}>
                <img
                  src={fileUrl(item.previewUrl)}
                  alt={item.title ?? ""}
                  className={cx("block bg-white", isScreen && frame.device === "phone" && fit === "fit" ? "h-full w-auto" : "w-full", frame.device === "phone" && isScreen && "rounded-[18px]")}
                />
                {item.width &&
                  item.height &&
                  boxes.map((b) =>
                    b.bbox ? (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => modal.open(b.id)}
                        title={`${label(b.type)}${b.title ? " · " + b.title : ""}`}
                        aria-label={`Open ${label(b.type)}${b.title ? ": " + b.title : ""}`}
                        className="group absolute rounded-[3px] border-[1.5px] border-[#ff2e93] bg-[#ff2e93]/[0.06] transition hover:bg-[#ff2e93]/15"
                        style={{
                          left: `${((b.bbox.x * item.scale) / item.width!) * 100}%`,
                          top: `${((b.bbox.y * item.scale) / item.height!) * 100}%`,
                          width: `${((b.bbox.w * item.scale) / item.width!) * 100}%`,
                          height: `${((b.bbox.h * item.scale) / item.height!) * 100}%`,
                        }}
                      >
                        <span className="absolute -top-[22px] left-[-1.5px] hidden whitespace-nowrap rounded-t-[4px] bg-[#ff2e93] px-1.5 py-0.5 text-[10px] font-medium text-white group-hover:block group-focus-visible:block" aria-hidden>
                          {label(b.type)}
                          {b.videoUrl && " ▶"}
                        </span>
                      </button>
                    ) : null,
                  )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function StackList({ items }: { items: string[] }) {
  return (
    <span className="flex flex-col items-end">
      {items.map((x) => (
        <span key={x}>{x}</span>
      ))}
    </span>
  );
}

const PlayIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
    <path d="M5 3.5v9l7.5-4.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

const LAYOUTS: Record<string, string> = { grid: "Grid", split: "Split (media + text)", centered: "Centered", "two-column": "Two columns", stack: "Stacked" };

/** Measured facts about a page section: layout, background, heading, contents. */
function SectionFacts({ info }: { info: SectionInfo }) {
  const c = info.counts ?? {};
  const rows: Array<[string, React.ReactNode]> = [
    ["Layout", `${LAYOUTS[info.layout] ?? info.layout}${info.columns > 1 ? ` · ${info.columns} columns` : ""}${info.repeats > 2 ? ` · ${info.repeats} repeated items` : ""}`],
    ["Alignment", info.align === "center" ? "Centered" : "Left"],
    [
      "Background",
      <span className="inline-flex items-center gap-1.5">
        {info.background && <span className="h-3.5 w-3.5 rounded-full ring-1 ring-black/10" style={{ background: info.background }} />}
        <span className="font-mono text-[12px]">{info.background}</span>
        <span className="text-muted">· {info.theme}{info.gradient ? " · gradient" : ""}{info.backgroundImage ? " · image" : ""}</span>
      </span>,
    ],
    ...(info.heading ? ([["Heading", `${info.heading}${info.headingSize ? ` — ${info.headingSize}px` : ""}${info.headingFont ? ` ${info.headingFont}` : ""}`]] as Array<[string, React.ReactNode]>) : []),
    ...(info.subheading ? ([["Subheading", info.subheading]] as Array<[string, React.ReactNode]>) : []),
    [
      "Contains",
      [
        c.buttons && `${c.buttons} buttons`,
        c.links && `${c.links} links`,
        c.media && `${c.media} images`,
        c.inputs && `${c.inputs} inputs`,
        c.headings && `${c.headings} headings`,
      ]
        .filter(Boolean)
        .join(", ") || "—",
    ],
    ["Height", `${info.height}px`],
  ];
  return (
    <Field title="Section">
      <div>
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3 border-t border-black/[0.08] py-[7px] text-[13px] first:border-0">
            <div className="text-grey w-24 shrink-0">{k}</div>
            <div className="min-w-0 flex-1 break-words">{v}</div>
          </div>
        ))}
      </div>
    </Field>
  );
}

function Field({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <div className="text-grey text-[13px]">{title}</div>
        {hint && <div className="text-[11px] text-faint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());

/** Measured spec: CSS for DOM components, size for detected ones, tokens for screens. */
function Spec({ item }: { item: Item }) {
  const t = item.tokens ?? {};
  const css = useMemo(() => {
    if (!t.styles) return null;
    const styles = t.styles as Record<string, string>;
    return [
      `.${item.type ?? "component"} {`,
      t.size ? `  width: ${t.size.width}px;\n  height: ${t.size.height}px;` : "",
      ...Object.entries(styles).map(([k, v]) => `  ${kebab(k)}: ${v};`),
      "}",
    ]
      .filter(Boolean)
      .join("\n");
  }, [item.id]);

  if (css) {
    const styles = t.styles as Record<string, string>;
    return (
      <Field title="Spec · CSS px = points">
        <div className="overflow-hidden border-y border-black/[0.08]">
          {t.size && <Row k="size" v={`${t.size.width} × ${t.size.height}`} />}
          {Object.entries(styles).map(([k, v]) => (
            <Row key={k} k={kebab(k)} v={v} />
          ))}
        </div>
        <button onClick={() => (copy(css), toast("CSS copied"))} className="mt-2 text-xs font-medium text-ink underline underline-offset-2">
          Copy CSS
        </button>
      </Field>
    );
  }
  if (t.size)
    return (
      <Field title="Spec">
        <div className="overflow-hidden border-y border-black/[0.08]">
          <Row k="size (pt)" v={`${t.size.width} × ${t.size.height}`} />
        </div>
      </Field>
    );
  if (t.fonts || t.cssVariables) return <TokenTable tokens={t} />;
  return null;
}

export function TokenTable({ tokens: t, open = false }: { tokens: Record<string, any>; open?: boolean }) {
  const list = (arr?: Array<{ value: string; count: number }>, n = 8) => (arr ?? []).slice(0, n).map((x) => x.value).join(", ");
  const vars = Object.entries((t.cssVariables ?? {}) as Record<string, string>);
  return (
    <Field title="Design tokens (measured)">
      <div className="overflow-hidden border-y border-black/[0.08]">
        <Row k="fonts" v={list(t.fonts, 4)} />
        <Row k="font sizes" v={list(t.fontSizes, 10)} />
        <Row k="weights" v={list(t.fontWeights)} />
        <Row k="radii" v={list(t.radii)} />
        <Row k="spacing" v={list(t.spacing, 10)} />
        <Row k="text" v={<ColorList arr={t.colors?.text} />} />
        <Row k="backgrounds" v={<ColorList arr={t.colors?.background} />} />
      </div>
      <div className="mt-2 flex gap-3">
        <button onClick={() => (copy(JSON.stringify(t, null, 2)), toast("Tokens copied"))} className="text-xs font-medium underline underline-offset-2">
          Copy JSON
        </button>
      </div>
      {vars.length > 0 && (
        <details className="mt-3 text-xs" open={open}>
          <summary className="cursor-pointer font-medium text-muted hover:text-ink">CSS variables ({vars.length})</summary>
          <div className="mt-2">
            <CodeBlock code={`:root {\n${vars.map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`} lang="CSS" />
          </div>
        </details>
      )}
    </Field>
  );
}

function ColorList({ arr }: { arr?: Array<{ value: string }> }) {
  return (
    <span className="flex flex-wrap gap-2">
      {(arr ?? []).slice(0, 10).map((c) => (
        <button
          type="button"
          key={c.value}
          title={c.value}
          aria-label={`Copy ${c.value}`}
          onClick={() => (copy(c.value), toast(`${c.value} copied`))}
          className="relative h-4 w-4 cursor-pointer rounded-[5px] ring-1 ring-black/10 before:absolute before:-inset-1 before:content-['']"
          style={{ background: c.value }}
        />
      ))}
    </span>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_1fr] gap-2 border-b border-black/[0.06] py-[7px] text-[11.5px] last:border-0">
      <div className="font-mono text-muted">{k}</div>
      <div className="break-all font-mono text-ink">{v || "—"}</div>
    </div>
  );
}
