import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, fileUrl, type Collection, type Item, type ItemDetail } from "../api";
import { Button, CodeBlock, cx, fidelityTone, Grid, Pill, Swatches } from "../components/ui";
import { copy, useApi } from "../hooks";

type Overlay = "none" | "sections" | "components";

export default function ItemPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, refresh } = useApi<ItemDetail>(`/api/items/${id}`);
  const { data: similar } = useApi<Item[]>(`/api/items/${id}/similar?limit=12`);
  const [overlay, setOverlay] = useState<Overlay>("none");

  if (!data) return <div className="text-sm text-zinc-500">Loading…</div>;
  const { item, source, capture, parent, sections, components } = data;
  const boxes = overlay === "sections" ? sections : overlay === "components" ? components : [];

  return (
    <div className="space-y-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* ---------------------------------------------------- image */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            {parent && (
              <Link to={`/item/${parent.id}`} className="text-sm text-zinc-500 hover:text-zinc-900">
                ← {parent.title || "Parent screen"}
              </Link>
            )}
            {(sections.length > 0 || components.length > 0) && (
              <div className="ml-auto flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs">
                {(["none", "sections", "components"] as Overlay[]).map((o) => (
                  <button
                    key={o}
                    onClick={() => setOverlay(o)}
                    className={cx("rounded-md px-2.5 py-1 font-medium capitalize", overlay === o ? "bg-zinc-900 text-white" : "text-zinc-600")}
                  >
                    {o === "none" ? "Image" : `${o} (${o === "sections" ? sections.length : components.length})`}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className={cx("overflow-hidden rounded-2xl border border-zinc-200", item.kind === "component" ? "checker p-10" : "bg-white")}>
            <div
              className="relative mx-auto"
              style={{
                // Show at true size in points (CSS px); components at 2× for legibility.
                width: item.width ? (item.width / (item.scale || 1)) * (item.kind === "component" ? 2 : 1) : undefined,
                maxWidth: "100%",
              }}
            >
              <img src={fileUrl(item.previewUrl)} alt={item.title ?? ""} className="block w-full" />
              {item.width &&
                item.height &&
                boxes.map((b) =>
                  b.bbox ? (
                    <button
                      key={b.id}
                      onClick={() => navigate(`/item/${b.id}`)}
                      title={`${b.type} · ${b.title ?? ""}`}
                      className="group absolute border-2 border-indigo-500/70 bg-indigo-500/5 transition hover:bg-indigo-500/15"
                      style={{
                        left: `${((b.bbox.x * item.scale) / item.width!) * 100}%`,
                        top: `${((b.bbox.y * item.scale) / item.height!) * 100}%`,
                        width: `${((b.bbox.w * item.scale) / item.width!) * 100}%`,
                        height: `${((b.bbox.h * item.scale) / item.height!) * 100}%`,
                      }}
                    >
                      <span className="absolute left-0 top-0 hidden -translate-y-full whitespace-nowrap rounded-t bg-indigo-600 px-1.5 py-0.5 text-[10px] font-medium text-white group-hover:block">
                        {b.type}
                      </span>
                    </button>
                  ) : null,
                )}
            </div>
          </div>
        </div>

        {/* ---------------------------------------------------- info */}
        <aside className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <Pill>{item.kind}</Pill>
              {item.type && <Pill tone="indigo">{item.type}</Pill>}
              <Pill>{item.platform}</Pill>
              <Pill tone={fidelityTone(item.fidelity)}>{item.fidelity}</Pill>
              {item.status !== "enriched" && <Pill tone={item.status === "failed" ? "red" : "amber"}>{item.status === "skipped" ? "untagged" : item.status}</Pill>}
            </div>
            <h1 className="text-xl font-semibold tracking-tight">{item.title || "Untitled"}</h1>
            <div className="text-sm text-zinc-500">
              <Link to={`/sources/${source.id}`} className="font-medium text-zinc-700 hover:underline">{source.name}</Link>
              {capture?.device && ` · ${capture.device}`}
              {capture?.colorScheme && ` · ${capture.colorScheme}`}
              {item.width && ` · ${item.width}×${item.height}px`}
              {item.scale !== 1 && ` @${item.scale}x`}
            </div>
            {item.pageUrl && (
              <a href={item.pageUrl} target="_blank" rel="noreferrer" className="block truncate text-xs text-indigo-600 hover:underline">
                {item.pageUrl}
              </a>
            )}
          </div>

          {item.description && <p className="text-sm leading-relaxed text-zinc-700">{item.description}</p>}

          {item.colors.length > 0 && (
            <Section title="Colours">
              <Swatches colors={item.colors} size="lg" />
            </Section>
          )}

          <Chips label="Style" values={item.styleTags} />
          <Chips label="Patterns" values={item.patterns} />
          <Chips label="Elements" values={item.elements} />
          <Chips label="Tags" values={item.tags} />

          <Spec item={item} />

          {item.html && (
            <Section title="HTML">
              <CodeBlock code={item.html} lang="html" />
            </Section>
          )}

          <Actions detail={data} onChange={refresh} />
        </aside>
      </div>

      {sections.length > 0 && (
        <Block title={`Sections · ${sections.length}`}>
          <Grid items={sections} />
        </Block>
      )}
      {components.length > 0 && (
        <Block title={`Components · ${components.length}`}>
          <Grid items={components} kind="component" />
        </Block>
      )}
      {similar && similar.length > 0 && (
        <Block title="Visually similar">
          <Grid items={similar} kind={item.kind} />
        </Block>
      )}
    </div>
  );
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</div>
        {right}
      </div>
      {children}
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

function Chips({ label, values }: { label: string; values: string[] }) {
  if (!values?.length) return null;
  return (
    <Section title={label}>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => (
          <Link key={v} to={`/?q=${encodeURIComponent(v)}`}>
            <Pill className="hover:bg-zinc-200">{v}</Pill>
          </Link>
        ))}
      </div>
    </Section>
  );
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());

function Spec({ item }: { item: Item }) {
  const t = item.tokens ?? {};
  if (t.styles) {
    const styles = t.styles as Record<string, string>;
    const css = [
      `.${item.type ?? "component"} {`,
      t.size ? `  width: ${t.size.width}px;\n  height: ${t.size.height}px;` : "",
      ...Object.entries(styles).map(([k, v]) => `  ${kebab(k)}: ${v};`),
      "}",
    ]
      .filter(Boolean)
      .join("\n");
    return (
      <Section title="Spec (CSS px = points)" right={<button className="text-xs text-indigo-600" onClick={() => copy(css)}>Copy CSS</button>}>
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white text-xs">
          {t.size && <Row k="size" v={`${t.size.width} × ${t.size.height}`} />}
          {Object.entries(styles).map(([k, v]) => (
            <Row key={k} k={kebab(k)} v={v} />
          ))}
        </div>
      </Section>
    );
  }
  if (t.size) {
    return (
      <Section title="Spec">
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white text-xs">
          <Row k="size (pt)" v={`${t.size.width} × ${t.size.height}`} />
        </div>
      </Section>
    );
  }
  if (t.fonts || t.cssVariables) {
    const list = (arr?: Array<{ value: string; count: number }>, n = 8) => (arr ?? []).slice(0, n).map((x) => x.value).join(", ");
    const vars = Object.entries((t.cssVariables ?? {}) as Record<string, string>);
    return (
      <Section title="Design tokens (measured)" right={<button className="text-xs text-indigo-600" onClick={() => copy(JSON.stringify(t, null, 2))}>Copy JSON</button>}>
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white text-xs">
          <Row k="fonts" v={list(t.fonts, 4)} />
          <Row k="font sizes" v={list(t.fontSizes, 10)} />
          <Row k="weights" v={list(t.fontWeights)} />
          <Row k="radii" v={list(t.radii)} />
          <Row k="spacing" v={list(t.spacing, 10)} />
          <Row k="text colours" v={<ColorList arr={t.colors?.text} />} />
          <Row k="backgrounds" v={<ColorList arr={t.colors?.background} />} />
        </div>
        {vars.length > 0 && (
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-zinc-600">CSS variables ({vars.length})</summary>
            <CodeBlock code={`:root {\n${vars.map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`} lang="css" />
          </details>
        )}
      </Section>
    );
  }
  return null;
}

function ColorList({ arr }: { arr?: Array<{ value: string }> }) {
  return (
    <span className="flex flex-wrap gap-1">
      {(arr ?? []).slice(0, 8).map((c) => (
        <span key={c.value} title={c.value} onClick={() => copy(c.value)} className="h-4 w-4 cursor-pointer rounded ring-1 ring-black/10" style={{ background: c.value }} />
      ))}
    </span>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-2 border-b border-zinc-100 px-3 py-1.5 last:border-0">
      <div className="font-mono text-zinc-500">{k}</div>
      <div className="break-all font-mono text-zinc-800">{v || "—"}</div>
    </div>
  );
}

function Actions({ detail, onChange }: { detail: ItemDetail; onChange: () => void }) {
  const navigate = useNavigate();
  const { data: collections, refresh } = useApi<Collection[]>("/api/collections");
  const [msg, setMsg] = useState<string | null>(null);
  const { item } = detail;
  const flash = (m: string) => (setMsg(m), setTimeout(() => setMsg(null), 2000));

  const addTo = async (value: string) => {
    if (!value) return;
    let colId = value;
    if (value === "__new") {
      const name = prompt("New collection name");
      if (!name) return;
      colId = (await api<{ id: string }>("/api/collections", { method: "POST", body: JSON.stringify({ name }) })).id;
      refresh();
    }
    await api(`/api/collections/${colId}/items`, { method: "POST", body: JSON.stringify({ itemId: item.id }) });
    flash("Saved to collection");
    onChange();
  };

  return (
    <div className="space-y-3 border-t border-zinc-200 pt-5">
      {detail.collections.length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-xs text-zinc-500">
          In:{" "}
          {detail.collections.map((c) => (
            <Link key={c.id} to={`/collections/${c.id}`}>
              <Pill tone="indigo">{c.name}</Pill>
            </Link>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <select
          value=""
          onChange={(e) => addTo(e.target.value)}
          className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm font-medium"
        >
          <option value="">Save to collection…</option>
          {collections?.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
          <option value="__new">+ New collection</option>
        </select>
        {item.imageUrl && (
          <a href={fileUrl(item.imageUrl)} target="_blank" rel="noreferrer">
            <Button>Original</Button>
          </a>
        )}
        <Button
          onClick={async () => {
            await api(`/api/items/${item.id}/retag`, { method: "POST" });
            flash("Re-tagging queued");
          }}
        >
          Re-tag
        </Button>
        <Button
          variant="danger"
          onClick={async () => {
            if (!confirm("Delete this item (and its sections/components)?")) return;
            await api(`/api/items/${item.id}`, { method: "DELETE" });
            navigate(-1);
          }}
        >
          Delete
        </Button>
      </div>
      <div className="font-mono text-[11px] text-zinc-400">
        id: {item.id} <button onClick={() => copy(item.id)} className="text-indigo-500">copy</button>
      </div>
      {msg && <div className="text-sm text-emerald-600">{msg}</div>}
    </div>
  );
}
