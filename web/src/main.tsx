import { StrictMode, useEffect, useId, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from "react-router";
import { getToken, setToken } from "./api";
import { useAuth } from "./auth";
import { SignInScreen } from "./components/SignIn";
import { AddDialog, type Tab } from "./components/AddDialog";
import { GlobalDrop } from "./components/GlobalDrop";
import { ItemModal } from "./components/ItemModal";
import { SearchPalette } from "./components/SearchPalette";
import { MobileBar, Sidebar } from "./components/Shell";
import { Button, Dialog, ToastHost } from "./components/ui";
import "./index.css";
import { ModalProvider } from "./modal";
import ActivityPage from "./pages/Activity";
import AppPage from "./pages/AppPage";
import Browse from "./pages/Browse";
import DesignPage from "./pages/Design";
import CollectionsPage, { CollectionPage } from "./pages/Collections";
import ConnectPage from "./pages/Connect";
import FlowPage from "./pages/FlowPage";
import ProjectsPage, { ProjectPage } from "./pages/Projects";
import { TaxonomyProvider } from "./taxonomy";

/** Shows the sign-in screen in Google mode until an allowed account (or a saved API token) is there. */
function Layout() {
  const auth = useAuth();
  const [tokenOpen, setTokenOpen] = useState(false);
  if (auth.status === "loading") return <div className="min-h-screen" />;
  if (auth.mode === "google" && (!auth.user || auth.denied) && !getToken())
    return (
      <>
        <SignInScreen auth={auth} onUseToken={() => setTokenOpen(true)} />
        <TokenDialog open={tokenOpen} onDone={() => location.reload()} onCancel={() => setTokenOpen(false)} />
      </>
    );
  return <Library />;
}

function Library() {
  const [needsToken, setNeedsToken] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<Tab | undefined>();

  useEffect(() => {
    const onAuth = () => setNeedsToken(true);
    const onAdd = (e: Event) => {
      setAddTab((e as CustomEvent<{ tab?: Tab } | undefined>).detail?.tab);
      setAddOpen(true);
    };
    const onSearch = () => setSearchOpen(true);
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
    window.addEventListener("open-search", onSearch);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("auth-required", onAuth);
      window.removeEventListener("open-add", onAdd);
      window.removeEventListener("open-search", onSearch);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <TaxonomyProvider>
      <ModalProvider>
        <div className="min-h-screen">
          <a href="#main" className="skip-link">
            Skip to content
          </a>
          <div data-app-chrome="side">
            <MobileBar />
            {/* recent.design frame: a fixed left column and the page beside it. */}
            <aside aria-label="Sidebar" className="fixed bottom-0 left-4 top-0 z-30 hidden w-[220px] overflow-y-auto lg:block">
              <Sidebar />
            </aside>
          </div>
          <main id="main" tabIndex={-1} data-app-chrome="page" className="px-4 focus:outline-none lg:ml-[252px] lg:pl-0">
            <RouteAnnouncer />
            <Outlet />
          </main>
          <ItemModal />
          <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
          <AddDialog open={addOpen} onClose={() => setAddOpen(false)} initialTab={addTab} />
          <GlobalDrop />
          <TokenDialog open={needsToken} onDone={() => (setNeedsToken(false), location.reload())} />
          <ToastHost />
        </div>
      </ModalProvider>
    </TaxonomyProvider>
  );
}

/**
 * Client-side navigation resets nothing on its own: name the tab after the page's heading
 * and move focus to the page, so screen readers start reading the new view (WCAG 2.4.2, 2.4.3).
 */
function RouteAnnouncer() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    const t = setTimeout(() => {
      const h1 = document.querySelector("#main h1");
      const name = h1?.querySelector(".font-medium")?.textContent?.trim() || h1?.textContent?.trim();
      document.title = name ? `${name} · Design Library` : "Design Library";
      if (first.current) return void (first.current = false);
      document.getElementById("main")?.focus({ preventScroll: true });
    }, 50);
    return () => clearTimeout(t);
  }, [pathname]);
  return null;
}

function TokenDialog({ open, onDone, onCancel }: { open: boolean; onDone: () => void; onCancel?: () => void }) {
  const [value, setValue] = useState("");
  const id = useId();
  return (
    <Dialog open={open} onClose={onCancel ?? (() => {})} width={420} labelledBy={`${id}-title`}>
      <form
        className="space-y-4 p-7"
        onSubmit={(e) => {
          e.preventDefault();
          setToken(value.trim());
          onDone();
        }}
      >
        <h2 id={`${id}-title`} className="text-[20px] font-semibold tracking-tight">
          Access token
        </h2>
        <p id={`${id}-hint`} className="text-[14px] text-muted">
          This library is protected. Enter the API_TOKEN configured on the server.
        </p>
        <label htmlFor={`${id}-token`} className="sr-only">
          Access token
        </label>
        <input
          id={`${id}-token`}
          aria-describedby={`${id}-hint`}
          autoFocus
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="glass-well h-11 w-full rounded-xl px-4 text-[14px] focus:bg-white focus:ring-2 ring-ink/10"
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
      { path: "/", element: <DesignPage /> },
      { path: "/videos", element: <DesignPage mode="videos" /> },
      { path: "/interactions", element: <DesignPage mode="interactions" /> },
      { path: "/illustrations", element: <DesignPage mode="illustrations" /> },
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
