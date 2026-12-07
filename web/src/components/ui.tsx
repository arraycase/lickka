import { useEffect, useRef, useState, type ReactNode } from "react";
import { fileUrl, type Swatch } from "../api";
import { copy, useKey } from "../hooks";
import { CheckIcon, ChevronDown, CloseIcon } from "./icons";

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------ buttons */

type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "outline";
export function Button({
  children,
  variant = "secondary",
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md" | "lg" }) {
  return (
    <button
      {...rest}
      className={cx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium transition-colors disabled:pointer-events-none disabled:opacity-40",
        size === "sm" && "h-8 px-3 text-[13px]",
        size === "md" && "h-9 px-4 text-sm",
        size === "lg" && "h-11 px-5 text-[15px]",
        variant === "primary" && "bg-ink text-white hover:bg-ink-2",
        variant === "secondary" && "bg-surface text-ink hover:bg-surface-2",
        variant === "outline" && "border border-line-2 bg-white text-ink hover:bg-hover",
        variant === "ghost" && "text-ink-2 hover:bg-surface",
        variant === "danger" && "bg-red-50 text-red-600 hover:bg-red-100",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function IconButton({
  children,
  label,
  className,
  active,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      {...rest}
      title={label}
      aria-label={label}
      className={cx(
        "relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface hover:text-ink",
        active && "bg-surface text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------ tags */

/** Small gray tag, as under screens on Mobbin ("Login", "Logging In"). */
export function Tag({
  children,
  onClick,
  active,
  className,
}: {
  children: ReactNode;
  onClick?: (e: React.MouseEvent) => void;
  active?: boolean;
  className?: string;
}) {
  const cls = cx(
    "inline-flex h-6 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors",
    active ? "bg-ink text-white" : "bg-surface text-ink-2",
    onClick && !active && "hover:bg-surface-2",
    className,
  );
  return onClick ? (
    <button onClick={onClick} className={cls}>
      {children}
    </button>
  ) : (
    <span className={cls}>{children}</span>
  );
}

/** Larger rounded chip (active filters, related categories). */
export function Chip({
  children,
  onRemove,
  onClick,
  active,
}: {
  children: ReactNode;
  onRemove?: () => void;
  onClick?: () => void;
  active?: boolean;
}) {
  return (
    <span
      onClick={onClick}
      className={cx(
        "inline-flex h-8 items-center gap-1 rounded-full pl-3 text-[13px] font-medium",
        onRemove ? "pr-1.5" : "pr-3",
        active ? "bg-ink text-white" : "bg-surface text-ink",
        onClick && "cursor-pointer hover:bg-surface-2",
      )}
    >
      {children}
      {onRemove && (
        <button onClick={onRemove} className="grid h-5 w-5 place-items-center rounded-full hover:bg-black/10" aria-label="Remove">
          <CloseIcon size={13} strokeWidth={2.2} />
        </button>
      )}
    </span>
  );
}

export const fidelityLabel = (f: string) => (f === "real-device" ? "Real device" : f === "design-file" ? "Design file" : "Inspiration");

/* ------------------------------------------------------------ segmented / tabs */

/** iOS | Android style pill toggle. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode }>;
  onChange: (v: T) => void;
  size?: "sm" | "md";
}) {
  return (
    <div className={cx("inline-flex shrink-0 rounded-full bg-surface p-[3px]", size === "sm" ? "h-8" : "h-9")}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-full px-3 font-medium transition-all",
            size === "sm" ? "text-xs" : "text-[13px]",
            value === o.value ? "bg-white text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Text tabs with an underline on the active one. */
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode; count?: number }>;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cx("no-scrollbar flex items-center gap-5 overflow-x-auto", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "relative h-9 whitespace-nowrap text-[14px] font-medium transition-colors",
            value === o.value ? "text-ink" : "text-faint hover:text-ink-2",
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="ml-1.5 text-faint">{o.count}</span>}
          {value === o.value && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-ink" />}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ menu / select */

export function Menu({
  trigger,
  children,
  align = "right",
  width = 220,
}: {
  trigger: (open: boolean) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", on);
    return () => document.removeEventListener("mousedown", on);
  }, [open]);
  useKey("Escape", () => setOpen(false), open);
  return (
    <div ref={ref} className="relative">
      <div onClick={() => setOpen((o) => !o)}>{trigger(open)}</div>
      {open && (
        <div
          style={{ width }}
          className={cx(
            "anim-pop absolute top-full z-50 mt-2 max-h-[60vh] overflow-y-auto rounded-2xl border border-line bg-white p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.12)]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  children,
  onClick,
  icon,
  danger,
  checked,
}: {
  children: ReactNode;
  onClick?: () => void;
  icon?: ReactNode;
  danger?: boolean;
  checked?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors hover:bg-surface",
        danger ? "text-red-600" : "text-ink",
      )}
    >
      {icon && <span className={danger ? "text-red-500" : "text-muted"}>{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {checked && <CheckIcon size={16} />}
    </button>
  );
}

export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  prefix,
  align = "right",
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  prefix?: string;
  align?: "left" | "right";
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Menu
      width={220}
      align={align}
      trigger={() => (
        <button className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-ink-2 hover:bg-surface">
          {prefix && <span className="text-muted">{prefix}</span>}
          {current?.label}
          <ChevronDown size={16} />
        </button>
      )}
    >
      {(close) =>
        options.map((o) => (
          <MenuItem key={o.value} checked={o.value === value} onClick={() => (onChange(o.value), close())}>
            {o.label}
          </MenuItem>
        ))
      }
    </Menu>
  );
}

/* ------------------------------------------------------------ dialog */

export function Dialog({
  open,
  onClose,
  children,
  width = 560,
  className,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  className?: string;
}) {
  useKey("Escape", onClose, open);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      className="anim-fade fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-[8vh]"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{ maxWidth: width }}
        className={cx("anim-pop w-full rounded-3xl bg-white shadow-[0_24px_80px_rgba(0,0,0,0.25)]", className)}
      >
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ misc */

export function AppIcon({ url, name, size = 24, className }: { url?: string | null; name?: string; size?: number; className?: string }) {
  const radius = Math.round(size * 0.225);
  if (url)
    return (
      <img
        src={fileUrl(url)}
        alt=""
        width={size}
        height={size}
        style={{ borderRadius: radius, width: size, height: size }}
        className={cx("shrink-0 bg-white object-contain ring-1 ring-black/[0.08]", className)}
      />
    );
  const letter = (name ?? "?").trim().charAt(0).toUpperCase();
  return (
    <span
      style={{ width: size, height: size, borderRadius: radius, fontSize: size * 0.45 }}
      className={cx("grid shrink-0 place-items-center bg-surface-2 font-semibold text-ink-2", className)}
    >
      {letter}
    </span>
  );
}

export function Swatches({ colors, size = "sm" }: { colors: Swatch[]; size?: "sm" | "lg" }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map((c) => (
        <button
          key={c.hex}
          title={`${c.hex} · ${(c.share * 100).toFixed(1)}% — click to copy`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            copy(c.hex);
            setCopied(c.hex);
            setTimeout(() => setCopied(null), 900);
          }}
          className={cx(
            "group relative ring-1 ring-black/10 transition-transform hover:scale-105",
            size === "lg" ? "h-9 w-9 rounded-xl" : "h-4 w-4 rounded-[5px]",
          )}
          style={{ background: c.hex }}
        >
          {size === "lg" && (
            <span className="pointer-events-none absolute -bottom-5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-muted group-hover:block">
              {copied === c.hex ? "copied" : c.hex}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-2xl bg-[#111] p-4 pr-20 font-mono text-[11.5px] leading-relaxed text-zinc-200">
        {code}
      </pre>
      <button
        onClick={() => {
          copy(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 1000);
        }}
        className="absolute right-2.5 top-2.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20"
      >
        {copied ? "Copied" : lang ? `Copy ${lang}` : "Copy"}
      </button>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl bg-surface px-6 py-24 text-center">
      <div className="text-lg font-semibold tracking-tight">{title}</div>
      {children && <div className="mt-1.5 max-w-md text-[14px] leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cx("inline-block h-4 w-4 animate-spin rounded-full border-2 border-line-2 border-t-ink", className)} />;
}

let toastSetter: ((m: string | null) => void) | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    toastSetter = setMsg;
    return () => {
      toastSetter = null;
    };
  }, []);
  if (!msg) return null;
  return (
    <div className="anim-pop fixed bottom-6 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-ink px-4 py-2.5 text-[13px] font-medium text-white shadow-lg">
      {msg}
    </div>
  );
}

export function toast(message: string) {
  toastSetter?.(message);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastSetter?.(null), 2200);
}
