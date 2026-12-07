import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, NavLink, Outlet, RouterProvider } from "react-router";
import { setToken } from "./api";
import { Button, cx } from "./components/ui";
import "./index.css";
import AddPage from "./pages/Add";
import CollectionsPage, { CollectionPage } from "./pages/Collections";
import ConnectPage from "./pages/Connect";
import ItemPage from "./pages/Item";
import JobsPage from "./pages/Jobs";
import LibraryPage from "./pages/Library";
import SourcesPage, { SourcePage } from "./pages/Sources";

function Layout() {
  const [needsToken, setNeedsToken] = useState(false);
  useEffect(() => {
    const on = () => setNeedsToken(true);
    window.addEventListener("auth-required", on);
    return () => window.removeEventListener("auth-required", on);
  }, []);
  const link = ({ isActive }: { isActive: boolean }) =>
    cx("rounded-lg px-3 py-1.5 text-sm font-medium transition", isActive ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100");
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-6 px-6">
          <NavLink to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid h-7 w-7 grid-cols-2 gap-0.5 rounded-lg bg-zinc-900 p-1.5">
              <span className="row-span-2 rounded-sm bg-white" />
              <span className="rounded-sm bg-white" />
              <span className="rounded-sm bg-indigo-300" />
            </span>
            Design Library
          </NavLink>
          <nav className="flex items-center gap-1">
            <NavLink to="/" end className={link}>Library</NavLink>
            <NavLink to="/sources" className={link}>Sources</NavLink>
            <NavLink to="/collections" className={link}>Collections</NavLink>
            <NavLink to="/jobs" className={link}>Jobs</NavLink>
            <NavLink to="/connect" className={link}>Connect</NavLink>
          </nav>
          <div className="ml-auto">
            <NavLink to="/add">
              <Button variant="primary">+ Add references</Button>
            </NavLink>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1600px] px-6 py-6">
        <Outlet />
      </main>
      {needsToken && <TokenDialog onDone={() => (setNeedsToken(false), location.reload())} />}
    </div>
  );
}

function TokenDialog({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <form
        className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-6 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          setToken(value.trim());
          onDone();
        }}
      >
        <div className="text-lg font-semibold">Access token</div>
        <p className="text-sm text-zinc-500">This library is protected. Enter the API_TOKEN configured on the server.</p>
        <input
          autoFocus
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500"
        />
        <Button variant="primary" className="w-full justify-center">Continue</Button>
      </form>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <LibraryPage /> },
      { path: "/item/:id", element: <ItemPage /> },
      { path: "/sources", element: <SourcesPage /> },
      { path: "/sources/:id", element: <SourcePage /> },
      { path: "/collections", element: <CollectionsPage /> },
      { path: "/collections/:id", element: <CollectionPage /> },
      { path: "/add", element: <AddPage /> },
      { path: "/jobs", element: <JobsPage /> },
      { path: "/connect", element: <ConnectPage /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
