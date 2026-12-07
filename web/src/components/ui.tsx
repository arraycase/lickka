import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { fileUrl, type Item, type Swatch } from "../api";
import { copy } from "../hooks";

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(" ");
}

export function Button({
  children,
  variant = "secondary",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return (
    <button
      {...rest}
      className={cx(
        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50",
        variant === "primary" && "bg-zinc-900 text-white hover:bg-zinc-700",
        variant === "secondary" && "border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100",
        variant === "ghost" && "text-zinc-600 hover:bg-zinc-100",
        variant === "danger" && "border border-red-200 bg-white text-red-600 hover:bg-red-50",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Pill({ children, tone = "zinc", className }: { children: ReactNode; tone?: "zinc" | "indigo" | "green" | "amber" | "red"; className?: string }) {
  const tones = {
    zinc: "bg-zinc-100 text-zinc-700",
    indigo: "bg-indigo-50 text-indigo-700",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
  };
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}

export const fidelityTone = (f: string) => (f === "real-device" ? "green" : f === "design-file" ? "indigo" : "amber") as "green" | "indigo" | "amber";

export function Swatches({ colors, size = "sm" }: { colors: Swatch[]; size?: "sm" | "lg" }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map((c) => (
        <button
          key={c.hex}
          title={`${c.hex} · ${(c.share * 100).toFixed(1)}%`}
          onClick={(e) => {
            e.preventDefault();
            copy(c.hex);
            setCopied(c.hex);
            setTimeout(() => setCopied(null), 900);
          }}
          className={cx(
            "rounded-md ring-1 ring-black/10 transition hover:scale-110",
            size === "sm" ? "h-4 w-4" : "flex h-9 items-end px-1.5 pb-0.5 text-[10px] font-mono",
          )}
          style={{ background: c.hex, minWidth: size === "lg" ? 64 : undefined }}
        >
          {size === "lg" && <span className="rounded bg-white/80 px-1 text-zinc-800">{copied === c.hex ? "copied" : c.hex}</span>}
        </button>
      ))}
    </div>
  );
}

export function ItemCard({ item, onSelect }: { item: Item; onSelect?: (i: Item) => void }) {
  const isComponent = item.kind === "component";
  return (
    <Link
      to={`/item/${item.id}`}
      onClick={onSelect ? (e) => (e.preventDefault(), onSelect(item)) : undefined}
      className="group block overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className={cx("relative overflow-hidden", isComponent ? "checker flex h-40 items-center justify-center p-4" : "bg-zinc-100")}>
        {item.thumbUrl ? (
          <img
            src={fileUrl(isComponent ? item.previewUrl ?? item.thumbUrl : item.thumbUrl)}
            loading="lazy"
            alt={item.title ?? ""}
            className={cx(isComponent ? "max-h-full max-w-full object-contain" : "w-full")}
            style={isComponent && item.width ? { width: item.width / (item.scale || 1) } : undefined}
          />
        ) : (
          <div className="aspect-[4/5]" />
        )}
        {item.similarity !== undefined && (
          <span className="absolute right-2 top-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white">
            {(item.similarity * 100).toFixed(0)}%
          </span>
        )}
      </div>
      <div className="space-y-1.5 p-3">
        <div className="line-clamp-1 text-sm font-medium">{item.title || item.type || "Untitled"}</div>
        <div className="flex items-center justify-between gap-2">
          <div className="line-clamp-1 text-xs text-zinc-500">
            {[item.type, item.sourceName].filter(Boolean).join(" · ")}
          </div>
          {item.colors.length > 0 && <Swatches colors={item.colors.slice(0, 4)} />}
        </div>
      </div>
    </Link>
  );
}

export function Grid({ items, kind }: { items: Item[]; kind?: string }) {
  if (kind === "component")
    return (
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
        {items.map((i) => (
          <ItemCard key={i.id} item={i} />
        ))}
      </div>
    );
  return (
    <div className="masonry columns-1 sm:columns-2 lg:columns-3 2xl:columns-4">
      {items.map((i) => (
        <ItemCard key={i.id} item={i} />
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-6 py-16 text-center">
      <div className="text-base font-semibold">{title}</div>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-zinc-500">{children}</div>}
    </div>
  );
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
  placeholder: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cx(
        "rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-zinc-400",
        value ? "text-zinc-900" : "text-zinc-500",
      )}
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => {
          copy(code);
          setDone(true);
          setTimeout(() => setDone(false), 1000);
        }}
        className="absolute right-2 top-2 rounded bg-white/10 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/20"
      >
        {done ? "Copied" : "Copy"}
      </button>
      <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-zinc-900 p-3 pr-16 font-mono text-[12px] leading-relaxed text-zinc-100" data-lang={lang}>
        {code}
      </pre>
    </div>
  );
}
