import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, fileUrl, type Item, type ItemDetail, type SectionInfo } from "../api";
import { copy, copyImage, useApi, useKey } from "../hooks";
import { useModal } from "../modal";
import { PLATFORM_LABEL, label } from "../taxonomy";
import { frameOf } from "./cards";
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

type Overlay = "none" | "sections" | "components";

export function ItemModal() {
  const [params] = useSearchParams();
  const id = params.get("item");
  const highlight = params.get("hl");
  const modal = useModal();
  const list = modal.list();
  const index = id ? list.indexOf(id) : -1;
  const prev = index > 0 ? list[index - 1] : null;
  const next = index >= 0 && index < list.length - 1 ? list[index + 1] : null;

  useKey("Escape", () => modal.close(), Boolean(id));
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
  return (
    <div className="backdrop-glass anim-fade fixed inset-0 z-50 flex items-stretch justify-center px-3 py-3 sm:px-16 sm:py-5" onMouseDown={() => modal.close()}>
      {prev && (
        <NavArrow side="left" onClick={() => modal.open(prev)} />
      )}
      {next && (
        <NavArrow side="right" onClick={() => modal.open(next)} />
      )}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="glass-thick anim-pop flex w-full max-w-[1400px] overflow-hidden rounded-[30px]"
      >
        <ModalBody key={id} id={id} highlight={highlight} position={index >= 0 ? `${index + 1} / ${list.length}` : null} />
      </div>
    </div>
  );
}

function NavArrow({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  return (
    <button
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className={cx(
        "glass absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-ink transition hover:scale-105 sm:grid",
        side === "left" ? "left-3" : "right-3",
      )}
      aria-label={side === "left" ? "Previous" : "Next"}
    >
      {side === "left" ? <ChevronLeft /> : <ChevronRight />}
    </button>
  );
}

function ModalBody({ id, highlight, position }: { id: string; highlight: string | null; position: string | null }) {
  const { data, refresh } = useApi<ItemDetail>(`/api/items/${id}`);
  const { data: similar } = useApi<Item[]>(`/api/items/${id}/similar?limit=6`);
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [fit, setFit] = useState<"fit" | "actual">("fit");
  const [hlType, setHlType] = useState<string | null>(null);
  const modal = useModal();
  const navigate = useNavigate();

  if (!data)
    return (
      <div className="flex flex-1">
        <div className="skeleton flex-1" />
        <div className="w-[380px] border-l border-black/[0.06]" />
      </div>
    );

  const { item, source, capture, parent, sections, components } = data;
  const isScreen = item.kind === "screen";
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

  const goFilter = (param: "pattern" | "element", value: string) => {
    const section = item.platform === "web" ? "/sites" : `/apps/${item.platform === "android" ? "android" : "ios"}`;
    navigate(`${section}/screens?${param}=${encodeURIComponent(value)}`);
  };

  return (
    <>
      {/* ---------------------------------------------------- image */}
      <div className="relative flex min-w-0 flex-1 flex-col bg-[linear-gradient(180deg,rgba(236,236,238,0.7),rgba(244,244,246,0.55))]">
        <div className="flex h-14 shrink-0 items-center gap-2 px-4">
          {(sections.length > 0 || components.length > 0) && (
            <Segmented<Overlay>
              size="sm"
              value={overlay}
              onChange={(v) => (setOverlay(v), setHlType(null))}
              options={[
                { value: "none", label: "Image" },
                ...(sections.length ? [{ value: "sections" as Overlay, label: `Sections ${sections.length}` }] : []),
                ...(components.length ? [{ value: "components" as Overlay, label: `Components ${components.length}` }] : []),
              ]}
            />
          )}
          {parent && (
            <button
              onClick={() => modal.open(parent.id)}
              className="glass inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium"
            >
              <ChevronLeft size={14} /> View in screen
            </button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {position && <span className="text-xs tabular-nums text-muted">{position}</span>}
            {isScreen && (
              <Segmented<"fit" | "actual">
                size="sm"
                value={fit}
                onChange={setFit}
                options={[
                  { value: "fit", label: tall ? "Fit width" : "Fit" },
                  { value: "actual", label: "1×" },
                ]}
              />
            )}
          </div>
        </div>
        <div className={cx("min-h-0 flex-1 overflow-auto px-6 pb-6", !isScreen && "flex items-center justify-center")}>
          <div
            className={cx(
              "relative mx-auto",
              !isScreen && "checker rounded-2xl p-10",
              isScreen && frame.device === "phone" && fit === "fit" && "h-full",
            )}
            style={
              isScreen
                ? fit === "actual"
                  ? { width: ptW ?? undefined }
                  : frame.device === "phone"
                    ? { aspectRatio: item.width && item.height ? `${item.width}/${item.height}` : undefined, maxWidth: "100%" }
                    : { maxWidth: Math.max(ptW ?? 0, 900) }
                : undefined
            }
          >
            <div
              className="relative"
              style={!isScreen ? { width: ptW ? Math.min(ptW * (ptW < 360 ? 2 : 1), 900) : undefined, maxWidth: "100%" } : { height: "100%" }}
            >
              <img
                src={fileUrl(item.previewUrl)}
                alt={item.title ?? ""}
                className={cx(
                  "block",
                  isScreen && frame.device === "phone" && fit === "fit" ? "h-full w-auto" : "w-full",
                  isScreen &&
                    (frame.device === "phone"
                      ? "rounded-[22px] border border-black/[0.07]"
                      : "rounded-xl border border-black/[0.07]"),
                  "bg-white shadow-[0_4px_24px_rgba(0,0,0,0.06)]",
                )}
              />
              {item.width &&
                item.height &&
                boxes.map((b) =>
                  b.bbox ? (
                    <button
                      key={b.id}
                      onClick={() => modal.open(b.id)}
                      title={`${label(b.type)}${b.title ? " · " + b.title : ""}`}
                      className="group absolute rounded-[3px] border-[1.5px] border-[#ff3b6b] bg-[#ff3b6b]/[0.06] transition hover:bg-[#ff3b6b]/15"
                      style={{
                        left: `${((b.bbox.x * item.scale) / item.width!) * 100}%`,
                        top: `${((b.bbox.y * item.scale) / item.height!) * 100}%`,
                        width: `${((b.bbox.w * item.scale) / item.width!) * 100}%`,
                        height: `${((b.bbox.h * item.scale) / item.height!) * 100}%`,
                      }}
                    >
                      <span className="absolute -top-[22px] left-[-1.5px] hidden whitespace-nowrap rounded-t-[4px] bg-[#ff3b6b] px-1.5 py-0.5 text-[10px] font-semibold text-white group-hover:block">
                        {label(b.type)}
                      </span>
                    </button>
                  ) : null,
                )}
            </div>
          </div>
        </div>
      </div>

      {/* ---------------------------------------------------- sidebar */}
      <aside className="flex w-[380px] shrink-0 flex-col border-l border-black/[0.06] bg-white/55">
        <div className="flex items-center gap-3 border-b border-black/[0.06] px-5 py-4">
          <Link to={`/app/${source.id}`} onClick={() => modal.close()} className="flex min-w-0 flex-1 items-center gap-3">
            <AppIcon url={source.iconUrl ?? item.sourceIconUrl} name={source.name} size={36} />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold hover:underline">{source.name}</div>
              <div className="truncate text-xs text-muted">
                {PLATFORM_LABEL[item.platform] ?? item.platform}
                {source.category && ` · ${source.category}`}
              </div>
            </div>
          </Link>
          <IconButton label="Close (Esc)" onClick={() => modal.close()}>
            <CloseIcon />
          </IconButton>
        </div>

        <div className="flex items-center gap-2 px-5 pt-4">
          <SaveMenu itemId={item.id} saved={data.collections.map((c) => c.id)} onSaved={refresh} align="left" />
          <IconButton
            label="Copy image"
            className="glass"
            onClick={async () => {
              try {
                await copyImage(fileUrl(item.imageUrl ?? item.previewUrl));
                toast("Image copied");
              } catch {
                toast("Copy failed — try Download");
              }
            }}
          >
            <CopyIcon size={18} />
          </IconButton>
          <a href={fileUrl(item.imageUrl)} download target="_blank" rel="noreferrer">
            <IconButton label="Download original" className="glass">
              <DownloadIcon size={18} />
            </IconButton>
          </a>
          <div className="ml-auto">
            <Menu
              width={230}
              trigger={() => (
                <IconButton label="More" className="glass">
                  <MoreIcon size={18} />
                </IconButton>
              )}
            >
              {(close) => (
                <>
                  {item.pageUrl && (
                    <MenuItem icon={<ExternalIcon size={16} />} onClick={() => (window.open(item.pageUrl!, "_blank"), close())}>
                      Open page URL
                    </MenuItem>
                  )}
                  <MenuItem icon={<CopyIcon size={16} />} onClick={() => (copy(item.id), toast("ID copied — use it with the MCP get_design tool"), close())}>
                    Copy ID (for agents)
                  </MenuItem>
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
                      if (!confirm(isScreen ? "Delete this screen and its sections/components?" : "Delete this element?")) return;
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

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {!isScreen && (
            <div>
              <div className="text-[15px] font-semibold">{label(item.type) || "Element"}</div>
              {item.title && item.title !== item.type && <div className="mt-0.5 text-[13px] text-muted">{item.title}</div>}
            </div>
          )}
          {item.description && <p className="text-[13px] leading-relaxed text-ink-2">{item.description}</p>}

          {isScreen && <DesignPanel item={item} onChange={refresh} />}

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
                        setOverlay("none");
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
              <div className="space-y-1">
                {data.appearsOn.map((a) => (
                  <button
                    key={a.itemId}
                    onClick={() => modal.open(a.screenId)}
                    className={cx(
                      "flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-[13px] font-medium hover:bg-black/[0.04]",
                      a.itemId === item.id && "bg-black/[0.04]",
                    )}
                  >
                    <GlobeIcon size={15} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{a.pageUrl ? new URL(a.pageUrl).pathname : a.title}</span>
                    {a.itemId === data.canonicalId && <span className="text-[11px] text-faint">first seen</span>}
                  </button>
                ))}
              </div>
            </Field>
          )}

          {data.flows.length > 0 && (
            <Field title="In flows">
              <div className="space-y-1">
                {data.flows.map((f) => (
                  <Link
                    key={f.id}
                    to={`/flow/${f.id}`}
                    onClick={() => modal.close()}
                    className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-[13px] font-medium hover:bg-black/[0.04]"
                  >
                    <FlowIcon size={16} className="text-muted" />
                    <span className="flex-1 truncate">{f.name}</span>
                    <span className="text-xs text-muted">Step {f.position + 1}</span>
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
              <summary className="cursor-pointer list-none text-xs font-medium text-muted hover:text-ink">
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
                    onClick={() => modal.open(s.id, similar.map((x) => x.id))}
                    className="overflow-hidden rounded-lg border border-black/[0.07] bg-surface"
                    style={{ aspectRatio: String(Math.max(frameOf(s).aspect, 0.46)) }}
                    title={s.sourceName}
                  >
                    <img src={fileUrl(s.thumbUrl)} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                  </button>
                ))}
              </div>
            </Field>
          )}
        </div>

        <div className="space-y-1 border-t border-black/[0.06] px-5 py-3 text-[11.5px] text-muted">
          <div className="flex flex-wrap gap-x-3">
            {ptW && ptH && (
              <span>
                {Math.round(ptW)}×{Math.round(ptH)} pt{item.scale !== 1 && ` @${item.scale}x`}
              </span>
            )}
            {capture?.device && <span>{capture.device}</span>}
            {capture?.colorScheme && <span className="capitalize">{capture.colorScheme}</span>}
            <span>{fidelityLabel(item.fidelity)}</span>
            <span>{new Date(item.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span>
          </div>
          {item.status !== "enriched" && (
            <div>{item.status === "skipped" ? "Not tagged by Claude (no API key) — tags come from the page structure." : `Tagging: ${item.status}`}</div>
          )}
        </div>
      </aside>
    </>
  );
}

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
      <div className="overflow-hidden rounded-2xl ring-1 ring-black/[0.06]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3 border-b border-black/[0.05] px-3 py-2 text-[12.5px] last:border-0">
            <div className="w-24 shrink-0 text-muted">{k}</div>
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
        <div className="text-xs font-semibold text-ink">{title}</div>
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
        <div className="overflow-hidden rounded-2xl border border-line">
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
        <div className="overflow-hidden rounded-2xl border border-line">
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
      <div className="overflow-hidden rounded-2xl border border-line">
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
    <span className="flex flex-wrap gap-1">
      {(arr ?? []).slice(0, 10).map((c) => (
        <span
          key={c.value}
          title={c.value}
          onClick={() => (copy(c.value), toast(`${c.value} copied`))}
          className="h-4 w-4 cursor-pointer rounded-[5px] ring-1 ring-black/10"
          style={{ background: c.value }}
        />
      ))}
    </span>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_1fr] gap-2 border-b border-line px-3 py-[7px] text-[11.5px] last:border-0">
      <div className="font-mono text-muted">{k}</div>
      <div className="break-all font-mono text-ink">{v || "—"}</div>
    </div>
  );
}
