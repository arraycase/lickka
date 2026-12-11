import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { setVideosPaused, subscribeVideosPaused, useOverlay, videosPaused } from "../a11y";
import type { Facets, Job } from "../api";
import { signOut, useAuth } from "../auth";
import { useApi } from "../hooks";
import { ActivityIcon, CloseIcon, PlusIcon, SearchIcon } from "./icons";
import { cx } from "./ui";

/** Our mark: the purple lips. Source in brand/, sizes made by scripts/make-logo.ts. */
export function Logo({ className }: { className?: string }) {
  return (
    <Link to="/" aria-label="Library home" className={cx("inline-flex items-center", className)}>
      <img src="/logo.png" alt="" width={32} height={32} className="h-8 w-8 select-none" draggable={false} />
    </Link>
  );
}

const open = {
  add: () => window.dispatchEvent(new Event("open-add")),
  search: () => window.dispatchEvent(new Event("open-search")),
};

type NavEntry = { to: string; label: string; match?: (p: string) => boolean; isNew?: boolean; hidden?: boolean };

function NavGroup({ title, entries, onNavigate }: { title: string; entries: NavEntry[]; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const id = useId();
  return (
    <div>
      <h2 id={id} className="text-faint mb-[5px] text-[13px] font-normal leading-[18.2px]">
        {title}
      </h2>
      <ul aria-labelledby={id} className="space-y-[5.8px]">
        {entries
          .filter((e) => !e.hidden)
          .map((e) => {
            const active = e.match ? e.match(pathname) : pathname === e.to;
            return (
              <li key={e.to}>
                <Link
                  to={e.to}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cx("inline-flex min-h-6 items-center gap-2 text-[13px] leading-[18.2px] transition-colors", active ? "text-ink" : "text-grey hover:text-ink")}
                >
                  {e.label}
                  {e.isNew && <span className="relative -top-px text-[11px] text-[#c8005f] underline decoration-wavy decoration-1 underline-offset-[3px]">new</span>}
                  {active && <span aria-hidden className="h-[5px] w-[5px] rounded-full bg-ink" />}
                </Link>
              </li>
            );
          })}
      </ul>
    </div>
  );
}

/** The left column on every page: logo, browse groups, and the intro + Add at the bottom. */
export function Sidebar({ onNavigate, className }: { onNavigate?: () => void; className?: string }) {
  const { data: facets } = useApi<Facets>("/api/facets");
  const { data: active } = useApi<Job[]>("/api/jobs?status=queued,running&limit=50", { pollMs: 3000 });
  const running = active?.length ?? 0;
  const { user } = useAuth();
  const p = facets?.platform ?? {};
  const k = facets?.kind ?? {};
  const total = (k.screen ?? 0) + (k.video ?? 0) + (k.section ?? 0) + (k.component ?? 0);
  const detailOf = (plat: string) => (path: string) => path.startsWith(`/apps/${plat}`);

  return (
    <div className={cx("flex h-full flex-col", className)}>
      <div className="flex h-[60px] shrink-0 items-center justify-between">
        <Logo />
        <button type="button" onClick={open.add} aria-label="Add references" className="pill-outline">
          Add
        </button>
      </div>
      <nav aria-label="Main" className="mt-[22px] space-y-[22px]">
        <NavGroup
          title="Browse"
          onNavigate={onNavigate}
          entries={[
            { to: "/", label: "Design" },
            { to: "/sites", label: "Websites", match: (x) => x.startsWith("/sites") },
            { to: "/interactions", label: "UI Interactions", isNew: true, match: (x) => x.startsWith("/interactions") },
            { to: "/videos", label: "Videos", match: (x) => x.startsWith("/videos") },
            { to: "/illustrations", label: "Illustrations", match: (x) => x.startsWith("/illustrations") },
            { to: "/apps/ios", label: "iOS Apps", match: detailOf("ios") },
            { to: "/apps/android", label: "Android Apps", match: detailOf("android") },
            { to: "/apps/other", label: "Other images", match: detailOf("other"), hidden: !p.unknown },
          ]}
        />
        <NavGroup
          title="Library"
          onNavigate={onNavigate}
          entries={[
            { to: "/collections", label: "Collections", match: (x) => x.startsWith("/collections") },
            { to: "/projects", label: "Projects", match: (x) => x.startsWith("/projects") },
          ]}
        />
        <NavGroup
          title="Agents"
          onNavigate={onNavigate}
          entries={[
            { to: "/connect", label: "Connect & tokens" },
            { to: "/activity", label: running ? `Activity · ${running} running` : "Activity" },
          ]}
        />
      </nav>

      <div className="mt-auto pt-10">
        <div className="mb-5 h-px w-4 bg-ink" />
        <p className="text-[13px] leading-[18.2px]">Your private library of designs, websites, apps and videos.</p>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={open.add} className="inline-flex h-7 items-center rounded-full bg-[oklch(0.15_0_0)] px-3 text-[13px] text-white hover:bg-[oklch(0.25_0_0)]">
            Add references
          </button>
        </div>
        <p className="text-grey mt-4 text-[13px] leading-[18.2px]">
          {total.toLocaleString()} references from {(p.web ?? 0) + (p.ios ?? 0) + (p.android ?? 0) + (p.unknown ?? 0) > 0 ? "your captures and uploads" : "nothing yet"}
          {k.video ? `, including ${k.video} video${k.video === 1 ? "" : "s"}` : ""}.
        </p>
        {user && (
          <div className="mt-6 flex items-center gap-2 text-[13px]">
            {user.photo && <img src={user.photo} alt="" referrerPolicy="no-referrer" className="h-5 w-5 rounded-full" />}
            <span className="text-grey min-w-0 flex-1 truncate" title={user.email}>
              {user.email}
            </span>
            <button type="button" onClick={() => void signOut()} className="text-grey shrink-0 hover:text-ink">
              Sign out
            </button>
          </div>
        )}
        <div className={cx("text-faint flex items-center justify-between pb-4 text-[13px]", user ? "mt-3" : "mt-6")}>
          <span>© {new Date().getFullYear()}</span>
          <span className="flex gap-3">
            <PauseVideos />
            <button type="button" onClick={open.search} className="text-grey hover:text-ink">
              Search
            </button>
            <Link to="/connect" onClick={onNavigate} className="text-grey hover:text-ink">
              Info
            </Link>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Stops looping card videos (WCAG 2.2.2). Starts on when the system asks for reduced motion. */
function PauseVideos() {
  const paused = useSyncExternalStore(subscribeVideosPaused, videosPaused);
  return (
    <button type="button" aria-pressed={paused} onClick={() => setVideosPaused(!paused)} className="text-grey hover:text-ink">
      {paused ? "Play videos" : "Pause videos"}
    </button>
  );
}

/** Small screens: logo and a menu button; the sidebar opens as a sheet. */
export function MobileBar() {
  const [openMenu, setOpenMenu] = useState(false);
  const { pathname } = useLocation();
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => setOpenMenu(false), [pathname]);
  useOverlay(sheet, openMenu, { onEscape: () => setOpenMenu(false) });
  return (
    <>
      <div className="sticky top-0 z-30 flex h-[60px] items-center justify-between bg-white px-4 lg:hidden">
        <Logo />
        <div className="flex items-center gap-1">
          <button type="button" onClick={open.search} aria-label="Search" className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/[0.05]">
            <SearchIcon size={19} />
          </button>
          <button type="button" onClick={() => setOpenMenu(true)} aria-label="Menu" aria-expanded={openMenu} className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/[0.05]">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
              <path d="M3 6.5h14M3 13.5h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
      {openMenu && (
        <div ref={sheet} role="dialog" aria-modal="true" aria-label="Menu" className="anim-fade fixed inset-0 z-[70] overflow-y-auto bg-white px-4 lg:hidden">
          <button type="button" onClick={() => setOpenMenu(false)} aria-label="Close menu" className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full hover:bg-black/[0.05]">
            <CloseIcon size={20} />
          </button>
          <Sidebar onNavigate={() => setOpenMenu(false)} className="[&>div:first-child>button]:mr-12" />
        </div>
      )}
    </>
  );
}

/** Title with a grey subtitle on one line, and the page's actions at the right (recent.design header). */
export function PageHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  const { data: active } = useApi<Job[]>("/api/jobs?status=queued,running&limit=50", { pollMs: 5000 });
  const running = active?.length ?? 0;
  return (
    <div className="flex min-h-[60px] items-center gap-3 py-3 lg:py-0">
      {icon}
      <h1 className="min-w-0 text-[16px] leading-tight">
        <span className="font-medium">{title}</span>
        {subtitle && <span className="text-grey ml-2 hidden text-[13px] sm:inline">{subtitle}</span>}
        {subtitle && <span className="sr-only sm:hidden">, {subtitle}</span>}
      </h1>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {actions}
        <button type="button" onClick={open.search} aria-label="Search" aria-keyshortcuts="Control+K Meta+K /" title="Search (⌘K)" className="hidden h-8 w-8 place-items-center rounded-full text-ink hover:bg-black/[0.05] lg:grid">
          <SearchIcon size={18} />
        </button>
        <Link to="/activity" aria-label={running ? `Activity, ${running} running` : "Activity"} title={running ? `${running} running` : "Activity"} className="relative hidden h-8 w-8 place-items-center rounded-full text-ink hover:bg-black/[0.05] lg:grid">
          <ActivityIcon size={18} />
          {running > 0 && <span aria-hidden className="absolute right-1 top-1 h-2 w-2 animate-pulse rounded-full bg-[#ff2e93] ring-2 ring-white" />}
        </Link>
        <button type="button" onClick={open.add} aria-label="Add references" title="Add references" className="text-grey grid h-8 w-8 place-items-center rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)] hover:text-ink">
          <PlusIcon size={16} strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
}

/** A row of recent.design pills that scrolls sideways on small screens, with extras at the right. */
export function PillBar({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="sticky top-[60px] z-20 -mx-4 flex h-[44px] items-center gap-3 bg-white px-4 lg:top-0 lg:mx-0 lg:px-0">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">{children}</div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  );
}

export function Pill({ active, onClick, children, to }: { active?: boolean; onClick?: () => void; children: ReactNode; to?: string }) {
  return to ? (
    <Link to={to} data-active={!!active} aria-current={active ? "page" : undefined} className="pill shrink-0">
      {children}
    </Link>
  ) : (
    <button type="button" onClick={onClick} data-active={!!active} aria-pressed={!!active} className="pill shrink-0">
      {children}
    </button>
  );
}
