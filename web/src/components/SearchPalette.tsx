import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { qs, type Suggestions } from "../api";
import { useApi, useDebounced } from "../hooks";
import { PLATFORM_LABEL } from "../taxonomy";
import { SearchIcon } from "./icons";
import { AppIcon, Dialog, cx } from "./ui";

type Base = { base: string; platform: string };
const baseFor = (platform: string | null | undefined): Base =>
  platform === "web"
    ? { base: "/sites", platform: "web" }
    : platform === "android"
      ? { base: "/apps/android", platform: "android" }
      : platform === "unknown"
        ? { base: "/apps/other", platform: "unknown" }
        : { base: "/apps/ios", platform: "ios" };
let viewing: string | null = null;

/** Detail pages (app, flow) say which platform they show, so the header and search follow it. */
export function useViewingPlatform(platform: string | null | undefined) {
  useEffect(() => {
    if (!platform) return;
    viewing = platform;
    window.dispatchEvent(new Event("viewing-platform"));
  }, [platform]);
}

/** Where the user is browsing: /apps/ios, /apps/android or /sites. */
export function useBrowseBase(): Base {
  const { pathname } = useLocation();
  const [, bump] = useState(0);
  useEffect(() => {
    const on = () => bump((n) => n + 1);
    window.addEventListener("viewing-platform", on);
    return () => window.removeEventListener("viewing-platform", on);
  }, []);
  const browsing = pathname.startsWith("/sites")
    ? "web"
    : pathname.startsWith("/apps/android")
      ? "android"
      : pathname.startsWith("/apps/other")
        ? "unknown"
        : pathname.startsWith("/apps")
          ? "ios"
          : null;
  useEffect(() => {
    if (browsing) sessionStorage.setItem("browse-platform", browsing);
  }, [browsing]);
  if (pathname.startsWith("/sites")) return baseFor("web");
  if (pathname.startsWith("/apps/android")) return baseFor("android");
  if (pathname.startsWith("/apps/other")) return baseFor("unknown");
  if (pathname.startsWith("/apps")) return baseFor("ios");
  if (pathname.startsWith("/app/") || pathname.startsWith("/flow/")) return baseFor(viewing);
  return baseFor(sessionStorage.getItem("browse-platform"));
}

export function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 120);
  const { base, platform } = useBrowseBase();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const { data } = useApi<Suggestions>(open ? `/api/suggest${qs({ q: dq, platform })}` : null);

  useEffect(() => {
    if (open) {
      setQ("");
      setTimeout(() => input.current?.focus(), 20);
    }
  }, [open]);

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  const hasResults =
    data && (data.apps.length || data.patterns.length || data.elements.length || data.flows.length || data.categories.length);

  return (
    <Dialog open={open} onClose={onClose} width={760} label="Search">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) go(`${base}/screens${qs({ q: q.trim() })}`);
        }}
        className="flex items-center gap-3 border-b border-line px-5"
      >
        <SearchIcon className="text-muted" />
        <input
          ref={input}
          type="search"
          aria-label="Search the library"
          aria-describedby="search-palette-status"
          data-autofocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Search ${PLATFORM_LABEL[platform]} apps, screens, UI elements, flows…`}
          className="h-16 flex-1 bg-transparent text-[16px] placeholder:text-faint"
        />
        <kbd aria-hidden className="glass-thumb rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted">esc</kbd>
      </form>

      <div id="search-palette-status" role="status" className="sr-only">
        {dq && data ? (hasResults ? `${[data.apps, data.patterns, data.elements, data.flows, data.categories].reduce((n, a) => n + a.length, 0)} suggestions` : "No suggestions. Press Enter to search screens.") : ""}
      </div>
      <div className="max-h-[60vh] overflow-y-auto p-3">
        {q.trim() && (
          <button
            type="button"
            onClick={() => go(`${base}/screens${qs({ q: q.trim() })}`)}
            className="mb-2 flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-black/[0.04]"
          >
            <span aria-hidden className="glass-well grid h-8 w-8 place-items-center rounded-lg">
              <SearchIcon size={16} />
            </span>
            <span className="text-[14px]">
              Search screens for <span className="font-semibold">“{q.trim()}”</span>
              <span className="ml-2 text-xs text-muted">text + visual similarity</span>
            </span>
          </button>
        )}

        {!hasResults && dq && <div className="px-3 py-8 text-center text-sm text-muted">No matching apps or categories — press Enter to search screens.</div>}

        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {data && data.apps.length > 0 && (
            <Group title={platform === "web" ? "Sites" : "Apps"}>
              {data.apps.map((a) => (
                <Row key={a.id} onClick={() => go(`/app/${a.id}`)}>
                  <AppIcon url={a.iconUrl} name={a.name} size={24} />
                  <span className="flex-1 truncate font-medium">{a.name}</span>
                  <span className="text-xs text-muted">{a.category ?? PLATFORM_LABEL[a.platform]}</span>
                </Row>
              ))}
            </Group>
          )}
          {data && data.patterns.length > 0 && (
            <Group title="Screens">
              {data.patterns.map((p) => (
                <Row key={p.slug} onClick={() => go(`${base}/screens${qs({ pattern: p.slug })}`)}>
                  <span className="flex-1 truncate">{p.label}</span>
                  <Count n={p.count} />
                </Row>
              ))}
            </Group>
          )}
          {data && data.elements.length > 0 && (
            <Group title="UI Elements">
              {data.elements.map((p) => (
                <Row key={p.slug} onClick={() => go(`${base}/ui-elements${qs({ type: p.slug })}`)}>
                  <span className="flex-1 truncate">{p.label}</span>
                  <Count n={p.count} />
                </Row>
              ))}
            </Group>
          )}
          {data && data.flows.length > 0 && (
            <Group title="Flows">
              {data.flows.map((p) => (
                <Row key={p.slug} onClick={() => go(`${base}/flows${qs({ flow: p.slug })}`)}>
                  <span className="flex-1 truncate">{p.label}</span>
                  <Count n={p.count} />
                </Row>
              ))}
            </Group>
          )}
          {data && data.categories.length > 0 && (
            <Group title="Categories">
              {data.categories.map((c) => (
                <Row key={c.label} onClick={() => go(`${base}${qs({ category: c.label })}`)}>
                  <span className="flex-1 truncate">{c.label}</span>
                  <Count n={c.count} />
                </Row>
              ))}
            </Group>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <h3 aria-hidden className="px-3 pb-1 pt-1 text-xs font-medium text-muted">
        {title}
      </h3>
      {children}
    </div>
  );
}

function Row({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cx("flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] hover:bg-black/[0.04]")}>
      {children}
    </button>
  );
}

const Count = ({ n }: { n: number }) => (n ? <span className="text-xs tabular-nums text-faint">{n}</span> : null);
