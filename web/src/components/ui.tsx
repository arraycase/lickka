import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useOverlay } from "../a11y";
import { fileUrl, type Swatch } from "../api";
import { copy } from "../hooks";
import { CheckIcon, ChevronDown, CloseIcon } from "./icons";

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------ buttons */

type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "outline" | "glass";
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
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full transition-colors disabled:pointer-events-none disabled:opacity-40",
        size === "sm" && "h-7 px-3 text-[13px]",
        size === "md" && "h-8 px-3.5 text-[13px]",
        size === "lg" && "h-10 px-5 text-[14px]",
        variant === "primary" && "btn-ink text-white",
        variant === "secondary" && "pill-flat text-ink",
        variant === "glass" && "glass text-ink hover:brightness-[1.02]",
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
        "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-black/[0.05] hover:text-ink",
        active && "bg-black/[0.063] text-ink",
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
    "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs transition-colors",
    active ? "bg-ink text-white" : "bg-surface text-ink-2",
    onClick && !active && "hover:bg-surface-2",
    className,
  );
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={cls}>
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
      className={cx(
        "inline-flex h-7 items-center gap-1 rounded-full pl-3 text-[13px]",
        onRemove ? "pr-1" : "pr-3",
        active ? "btn-ink text-white" : "pill-flat text-ink",
      )}
    >
      {onClick ? (
        <button type="button" onClick={onClick} aria-pressed={active} className="-ml-3 h-full rounded-full pl-3 pr-0.5">
          {children}
        </button>
      ) : (
        children
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="grid h-6 w-6 place-items-center rounded-full hover:bg-black/10"
          aria-label={typeof children === "string" ? `Remove ${children}` : "Remove filter"}
        >
          <CloseIcon size={13} strokeWidth={2.2} />
        </button>
      )}
    </span>
  );
}

export const fidelityLabel = (f: string) => (f === "real-device" ? "Real device" : f === "design-file" ? "Design file" : "Inspiration");

/* ------------------------------------------------------------ segmented / tabs */

/** iOS-style segmented control: recessed track with a sliding raised thumb. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
  className,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode }>;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  className?: string;
  /** Names the group for screen readers, e.g. "Platform". */
  label?: string;
}) {
  return (
    <PillGroup
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      className={cx("glass-well", size === "sm" ? "h-7" : "h-8", className)}
      itemClass={size === "sm" ? "px-2.5 text-xs" : "px-3 text-[13px]"}
    />
  );
}

/** recent.design pill row: separate grey pills, the active one black. */
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  className,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode; count?: number }>;
  onChange: (v: T) => void;
  className?: string;
  label?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cx("flex shrink-0 items-center gap-2", className)}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} data-active={value === o.value} onClick={() => onChange(o.value)} className="pill">
          {o.label}
          {o.count !== undefined && <span className="tabular-nums opacity-60">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Shared engine: buttons in a rounded track, with a thumb that slides to the active one. */
function PillGroup<T extends string>({
  value,
  options,
  onChange,
  className,
  itemClass,
  thumbClass = "thumb-flat",
  label,
}: {
  label?: string;
  value: T;
  options: Array<{ value: T; label: ReactNode }>;
  onChange: (v: T) => void;
  className?: string;
  itemClass?: string;
  thumbClass?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const el = track.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"]`);
    if (!el) return setThumb(null);
    const place = () => setThumb({ left: el.offsetLeft, width: el.offsetWidth });
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options.length]);
  return (
    <div ref={track} role="group" aria-label={label} className={cx("no-scrollbar relative inline-flex shrink-0 items-stretch overflow-x-auto rounded-full p-[3px]", className)}>
      {thumb && (
        <span
          aria-hidden
          className={cx(thumbClass, "absolute bottom-[3px] top-[3px] rounded-full transition-[left,width] duration-300 ease-[cubic-bezier(.3,1.3,.5,1)]")}
          style={{ left: thumb.left, width: thumb.width }}
        />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          data-value={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "relative z-[1] whitespace-nowrap rounded-full transition-colors",
            itemClass,
            value === o.value ? "text-ink" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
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
  const menuId = useId();
  const triggerButton = () => ref.current?.querySelector<HTMLElement>(":scope > [data-menu-trigger] button, :scope > [data-menu-trigger] a");
  const items = () => [...(ref.current?.querySelectorAll<HTMLElement>("[data-menu-panel] [role=menuitem], [data-menu-panel] input") ?? [])];
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", on);
    requestAnimationFrame(() => items()[0]?.focus());
    return () => document.removeEventListener("mousedown", on);
  }, [open]);
  // Tell assistive tech what the trigger opens and whether it is open.
  useEffect(() => {
    const b = triggerButton();
    if (!b) return;
    b.setAttribute("aria-haspopup", "menu");
    b.setAttribute("aria-expanded", String(open));
    if (open) b.setAttribute("aria-controls", menuId);
    else b.removeAttribute("aria-controls");
  });
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerButton()?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      return close();
    }
    if (e.key === "Tab") return setOpen(false);
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || (list[i].tagName === "INPUT" && e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    const to =
      e.key === "ArrowDown" ? list[(i + 1) % list.length] : e.key === "ArrowUp" ? list[(i - 1 + list.length) % list.length] : e.key === "Home" ? list[0] : e.key === "End" ? list[list.length - 1] : null;
    if (to) {
      e.preventDefault();
      to.focus();
    }
  };
  return (
    // Clicks inside a menu never reach a card or row it sits on.
    <div ref={ref} className="relative" onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()}>
      <div data-menu-trigger className="contents" onClick={() => setOpen((o) => !o)}>
        {trigger(open)}
      </div>
      {open && (
        <div
          id={menuId}
          role="menu"
          data-menu-panel
          style={{ width }}
          className={cx(
            "anim-pop absolute top-full z-50 mt-1.5 max-h-[60vh] overflow-y-auto rounded-xl bg-white p-1 shadow-[0_0_0_1px_rgba(0,0,0,0.08),0_8px_24px_-6px_rgba(0,0,0,0.14)]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {children(() => close())}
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
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked === undefined ? undefined : checked}
      onClick={onClick}
      className={cx(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-black/[0.04] focus-visible:bg-black/[0.04]",
        danger ? "text-red-600" : "text-ink",
      )}
    >
      {icon && <span className={danger ? "text-red-500" : "text-muted"}>{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {checked && <CheckIcon size={15} />}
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
      width={150}
      align={align}
      trigger={() => (
        <button type="button" className="pill-outline pr-2.5">
          {prefix && <span className="text-grey">{prefix}</span>}
          {current?.label}
          <ChevronDown size={13} className="text-faint" />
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
  label,
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  className?: string;
  /** Accessible name when the dialog has no visible title. */
  label?: string;
  /** id of the dialog's visible title. */
  labelledBy?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useOverlay(panel, open, { onEscape: onClose });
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
      className="backdrop-glass anim-fade fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto p-4 pt-[8vh]"
      onMouseDown={onClose}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ maxWidth: width }}
        className={cx("anim-pop w-full rounded-2xl bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_24px_60px_-20px_rgba(0,0,0,0.3)]", className)}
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
    <div className={cx("flex flex-wrap", size === "lg" ? "gap-1.5" : "gap-2")}>
      {colors.map((c) => (
        <button
          type="button"
          key={c.hex}
          title={`${c.hex} · ${(c.share * 100).toFixed(1)}% — click to copy`}
          aria-label={`Copy ${c.hex}, ${(c.share * 100).toFixed(0)}% of the image`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            copy(c.hex);
            setCopied(c.hex);
            setTimeout(() => setCopied(null), 900);
          }}
          className={cx(
            "group relative ring-1 ring-black/10 transition-transform hover:scale-105",
            // Small swatches keep their 16px look but get a 24px hit area (WCAG 2.5.8).
            size === "lg" ? "h-9 w-9 rounded-xl" : "h-4 w-4 rounded-[5px] before:absolute before:-inset-1 before:content-['']",
          )}
          style={{ background: c.hex }}
        >
          {size === "lg" && (
            <span aria-hidden className="pointer-events-none absolute -bottom-5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-muted group-hover:block group-focus-visible:block">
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
        type="button"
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
    <div className="flex flex-col items-center justify-center rounded-lg bg-[#f6f6f6] px-6 py-24 text-center">
      <div className="text-[15px] font-medium">{title}</div>
      {children && <div className="text-grey mt-1.5 max-w-md text-[13px] leading-relaxed">{children}</div>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span role="status" aria-label="Loading" className={cx("inline-block h-4 w-4 animate-spin rounded-full border-2 border-line-2 border-t-ink", className)} />;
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
  // The live region is always in the page, so screen readers announce each new message.
  return (
    <div role="status" aria-live="polite" className="fixed bottom-6 left-1/2 z-[90] -translate-x-1/2">
      {msg && <div className="glass-dark anim-pop rounded-full px-5 py-3 text-[13px] font-medium">{msg}</div>}
    </div>
  );
}

export function toast(message: string) {
  toastSetter?.(message);
  clearTimeout(toastTimer);
  // Long enough to read; longer messages stay up longer.
  toastTimer = setTimeout(() => toastSetter?.(null), Math.max(4000, message.length * 80));
}
