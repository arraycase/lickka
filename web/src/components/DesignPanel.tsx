import { useState } from "react";
import { api, type Item } from "../api";
import { label, useTaxonomy } from "../taxonomy";
import { CheckIcon } from "./icons";
import { Menu, MenuItem, cx, toast } from "./ui";

const MEASURED = new Set(["dark", "light", "colorful", "monochrome", "gradient", "photographic", "minimal-color"]);

const SOURCE_LABEL: Record<string, string> = {
  clip: "Auto",
  rules: "Rules",
  claude: "Claude",
  user: "You",
};

/**
 * What the image is and its visual style, with one-click corrections. A correction is kept
 * for good and teaches the classifier: similar images follow it.
 */
export function DesignPanel({ item, onChange }: { item: Item; onChange: () => void }) {
  const tax = useTaxonomy();
  const [busy, setBusy] = useState(false);
  const c = item.classification;
  if (!tax || item.kind !== "screen") return null;
  const visual = new Set(tax.visualStyles);
  const styles = item.styleTags.filter((t) => visual.has(t));
  const colour = item.styleTags.filter((t) => !visual.has(t) && MEASURED.has(t));
  const scoreOf = (slug: string) => c?.scores.find((s) => s.value === slug)?.score;
  const top = c?.scores[0];

  const save = async (body: { designType?: string; styles?: string[]; confirm?: boolean }, message: string) => {
    setBusy(true);
    try {
      await api(`/api/items/${item.id}/design`, { method: "PUT", body: JSON.stringify(body) });
      toast(message);
      onChange();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cx("rounded-[18px] p-3.5", c?.needsReview ? "bg-amber-50 ring-1 ring-amber-200/70" : "bg-black/[0.03]")}>
      <div className="mb-2.5 flex items-center justify-between">
        <div className="text-xs font-semibold text-ink">Type &amp; style</div>
        {c && (
          <span className="text-[11px] text-muted" title={c.examples ? `${c.examples} of your labelled images helped` : undefined}>
            {c.needsReview ? "Unsure — please check" : c.from === "user" ? "Set by you" : `${SOURCE_LABEL[c.from]}${top && c.from === "clip" ? ` · ${Math.round(top.score * 100)}%` : ""}`}
            {c.examples > 0 && c.from !== "user" ? ` · learnt from ${c.examples}` : ""}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Menu
          align="left"
          width={260}
          trigger={() => (
            <button
              disabled={busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-[13px] font-medium text-white hover:bg-ink/90"
            >
              {item.designType ? label(item.designType) : "Set type"}
              <span className="text-white/60">▾</span>
            </button>
          )}
        >
          {(close) =>
            tax.designTypes.map((d) => {
              const s = scoreOf(d.slug);
              return (
                <MenuItem
                  key={d.slug}
                  checked={item.designType === d.slug}
                  onClick={() => {
                    close();
                    if (d.slug !== item.designType || c?.from !== "user")
                      void save({ designType: d.slug }, "Type saved. Similar images will follow it.");
                  }}
                >
                  <span className="flex w-full items-center justify-between gap-3">
                    {d.label}
                    {s !== undefined && c?.from !== "user" && <span className="text-[11px] tabular-nums text-faint">{Math.round(s * 100)}%</span>}
                  </span>
                </MenuItem>
              );
            })
          }
        </Menu>

        {styles.map((s) => (
          <button
            key={s}
            disabled={busy}
            title="Remove this style"
            aria-label={`Remove style ${label(s)}`}
            onClick={() => save({ styles: styles.filter((x) => x !== s) }, `Removed “${label(s)}”`)}
            className="group inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-[13px] font-medium text-ink shadow-[0_0_0_0.5px_rgba(0,0,0,0.12)] hover:bg-white/70"
          >
            {label(s)}
            <span className="text-faint group-hover:text-ink">×</span>
          </button>
        ))}

        <Menu
          align="left"
          width={220}
          trigger={() => (
            <button disabled={busy} className="inline-flex h-8 items-center rounded-full px-3 text-[13px] font-medium text-muted hover:bg-black/[0.05] hover:text-ink">
              + Style
            </button>
          )}
        >
          {(close) =>
            tax.visualStyles.map((s) => (
              <MenuItem
                key={s}
                checked={styles.includes(s)}
                onClick={() => {
                  close();
                  const next = styles.includes(s) ? styles.filter((x) => x !== s) : [...styles, s];
                  void save({ styles: next }, styles.includes(s) ? `Removed “${label(s)}”` : `Added “${label(s)}”`);
                }}
              >
                {label(s)}
              </MenuItem>
            ))
          }
        </Menu>
      </div>

      {colour.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1 text-[11px] text-muted">
          <span>Measured:</span>
          {colour.map((t) => (
            <span key={t}>{label(t)}</span>
          ))}
        </div>
      )}

      {c && c.from !== "user" && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-black/[0.06] pt-3">
          <span className="text-[11px] leading-snug text-muted">Your labels teach the classifier: similar images follow them.</span>
          <button
            disabled={busy}
            onClick={() => save({ confirm: true }, "Thanks. Saved as an example.")}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-medium shadow-[0_0_0_0.5px_rgba(0,0,0,0.12)] hover:bg-white/70"
          >
            <CheckIcon size={14} />
            Looks right
          </button>
        </div>
      )}
    </div>
  );
}
