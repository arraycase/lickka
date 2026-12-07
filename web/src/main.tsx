import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, Navigate, NavLink, Outlet, RouterProvider, useLocation } from "react-router";
import { setToken, type Facets, type Job } from "./api";
import { AddDialog } from "./components/AddDialog";
import { ActivityIcon, BookmarkIcon, FolderIcon, PlugIcon, PlusIcon, SearchIcon } from "./components/icons";
import { ItemModal } from "./components/ItemModal";
import { SearchPalette, useBrowseBase } from "./components/SearchPalette";
import { Button, Dialog, IconButton, ToastHost, cx } from "./components/ui";
import { useApi } from "./hooks";
import "./index.css";
import { ModalProvider } from "./modal";
import ActivityPage from "./pages/Activity";
import AppPage from "./pages/AppPage";
import Browse from "./pages/Browse";
import CollectionsPage, { CollectionPage } from "./pages/Collections";
import ConnectPage from "./pages/Connect";
import FlowPage from "./pages/FlowPage";
import ProjectsPage, { ProjectPage } from "./pages/Projects";
import { PLATFORM_LABEL, TaxonomyProvider } from "./taxonomy";

function Logo() {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="Design Library home">
      <span className="btn-ink grid h-8 w-8 grid-cols-2 gap-[3px] rounded-[9px] p-[7px]">
        <span className="row-span-2 rounded-[2px] bg-white" />
        <span className="rounded-[2px] bg-white" />
        <span className="rounded-full bg-white" />
      </span>
      <span className="hidden text-[16px] font-semibold tracking-[-0.02em] lg:block">Library</span>
    </Link>
  );
}

function Header({ onSearch, onAdd }: { onSearch: () => void; onAdd: () => void }) {
  const { platform } = useBrowseBase();
  const { pathname } = useLocation();
  const { data: active } = useApi<Job[]>("/api/jobs?status=queued,running&limit=50", { pollMs: 3000 });
  const running = active?.length ?? 0;
  const top = ({ isActive }: { isActive: boolean }) =>
    cx("text-[15px] font-medium transition-colors", isActive ? "text-ink" : "text-faint hover:text-ink-2");
  const detail = pathname.startsWith("/app/") || pathname.startsWith("/flow/");
  const appsActive = pathname.startsWith("/apps") || (detail && platform !== "web");
  const sitesActive = pathname.startsWith("/sites") || (detail && platform === "web");

  return (
    <header className="glass-bar sticky top-0 z-30 h-16">
      <div className="mx-auto flex h-full max-w-[1680px] items-center gap-3 px-4 sm:gap-6 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-5">
          <NavLink to="/apps/ios" className={() => top({ isActive: appsActive })}>
            Apps
          </NavLink>
          <NavLink to="/sites" className={() => top({ isActive: sitesActive })}>
            Sites
          </NavLink>
        </nav>
        <button
          onClick={onSearch}
          aria-label="Search"
          className="glass-well ml-auto flex h-10 w-10 shrink-0 items-center justify-center gap-2.5 rounded-full text-left text-[14px] text-muted transition-colors hover:bg-black/[0.07] sm:mx-auto sm:w-full sm:max-w-[520px] sm:shrink sm:justify-start sm:px-4"
        >
          <SearchIcon size={18} className="shrink-0 text-muted" />
          <span className="hidden flex-1 truncate sm:block">Search on {PLATFORM_LABEL[platform]}…</span>
          <kbd className="glass-thumb hidden rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted sm:block">⌘K</kbd>
        </button>
        <div className="flex items-center gap-1">
          <NavLink to="/projects">
            {({ isActive }) => (
              <IconButton label="Projects" active={isActive}>
                <FolderIcon />
              </IconButton>
            )}
          </NavLink>
          <NavLink to="/collections">
            {({ isActive }) => (
              <IconButton label="Collections" active={isActive}>
                <BookmarkIcon />
              </IconButton>
            )}
          </NavLink>
          <NavLink to="/activity">
            {({ isActive }) => (
              <IconButton label={running ? `Activity — ${running} running` : "Activity"} active={isActive}>
                <ActivityIcon />
                {running > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 animate-pulse rounded-full bg-[#ff3b6b] ring-2 ring-white" />}
              </IconButton>
            )}
          </NavLink>
          <NavLink to="/connect" className="hidden sm:block">
            {({ isActive }) => (
              <IconButton label="Connect agents (MCP)" active={isActive}>
                <PlugIcon />
              </IconButton>
            )}
          </NavLink>
          <Button variant="primary" className="ml-2" onClick={onAdd}>
            <PlusIcon size={17} strokeWidth={2.2} />
            <span className="hidden sm:inline">Add</span>
          </Button>
        </div>
      </div>
    </header>
  );
}

function Layout() {
  const [needsToken, setNeedsToken] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    const onAuth = () => setNeedsToken(true);
    const onAdd = () => setAddOpen(true);
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable;
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("auth-required", onAuth);
    window.addEventListener("open-add", onAdd);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("auth-required", onAuth);
      window.removeEventListener("open-add", onAdd);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <TaxonomyProvider>
      <ModalProvider>
        <div className="min-h-screen">
          <Header onSearch={() => setSearchOpen(true)} onAdd={() => setAddOpen(true)} />
          <main className="mx-auto max-w-[1680px] px-4 sm:px-8">
            <Outlet />
          </main>
          <ItemModal />
          <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
          <AddDialog open={addOpen} onClose={() => setAddOpen(false)} />
          <TokenDialog open={needsToken} onDone={() => (setNeedsToken(false), location.reload())} />
          <ToastHost />
        </div>
      </ModalProvider>
    </TaxonomyProvider>
  );
}

/** Opens wherever there is content: iOS, then Android, then Sites. */
function Home() {
  const { data } = useApi<Facets>("/api/facets");
  if (!data) return null;
  const p = data.platform;
  if (p.ios) return <Navigate to="/apps/ios" replace />;
  if (p.android) return <Navigate to="/apps/android" replace />;
  if (p.web) return <Navigate to="/sites" replace />;
  if (p.unknown) return <Navigate to="/apps/other" replace />;
  return <Navigate to="/apps/ios" replace />;
}

function TokenDialog({ open, onDone }: { open: boolean; onDone: () => void }) {
  const [value, setValue] = useState("");
  return (
    <Dialog open={open} onClose={() => {}} width={420}>
      <form
        className="space-y-4 p-7"
        onSubmit={(e) => {
          e.preventDefault();
          setToken(value.trim());
          onDone();
        }}
      >
        <div className="text-[20px] font-semibold tracking-tight">Access token</div>
        <p className="text-[14px] text-muted">This library is protected. Enter the API_TOKEN configured on the server.</p>
        <input
          autoFocus
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="glass-well h-11 w-full rounded-xl px-4 text-[14px] outline-none focus:bg-white focus:ring-2 ring-ink/10"
        />
        <Button variant="primary" size="lg" className="w-full">
          Continue
        </Button>
      </form>
    </Dialog>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/apps", element: <Navigate to="/apps/ios" replace /> },
      { path: "/apps/:platform", element: <Browse section="apps" /> },
      { path: "/apps/:platform/:tab", element: <Browse section="apps" /> },
      { path: "/sites", element: <Browse section="sites" /> },
      { path: "/sites/:tab", element: <Browse section="sites" /> },
      { path: "/app/:id", element: <AppPage /> },
      { path: "/app/:id/:tab", element: <AppPage /> },
      { path: "/flow/:id", element: <FlowPage /> },
      { path: "/projects", element: <ProjectsPage /> },
      { path: "/projects/:ref", element: <ProjectPage /> },
      { path: "/projects/:ref/:tab", element: <ProjectPage /> },
      { path: "/collections", element: <CollectionsPage /> },
      { path: "/collections/:id", element: <CollectionPage /> },
      { path: "/activity", element: <ActivityPage /> },
      { path: "/jobs", element: <Navigate to="/activity" replace /> },
      { path: "/connect", element: <ConnectPage /> },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
