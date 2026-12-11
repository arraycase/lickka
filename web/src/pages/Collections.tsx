import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, type Collection, type Item, type Project } from "../api";
import { ElementGrid, GridSkeleton, Mosaic, ScreenGrid } from "../components/cards";
import { BookmarkIcon, FolderIcon, MoreIcon, PlusIcon, TrashIcon } from "../components/icons";
import { Button, Dialog, Empty, IconButton, Menu, MenuItem, Tabs, toast } from "../components/ui";
import { useApi } from "../hooks";

export default function CollectionsPage() {
  const { data, refresh } = useApi<Collection[]>("/api/collections");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  return (
    <div className="pb-24 pt-[21px]">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[16px] font-medium ">Collections</h1>
          <p className="text-grey mt-0.5 text-[13px]">Boards of saved screens and UI elements. Agents can save here too.</p>
        </div>
        <Button variant="primary" onClick={() => setOpen(true)}>
          <PlusIcon size={17} /> New collection
        </Button>
      </div>
      <div className="mt-10">
        {!data && <GridSkeleton kind="card" n={3} />}
        {data && !data.length && (
          <Empty title="No collections yet">Use the bookmark on any screen or element to save it into a collection like “Onboarding ideas”.</Empty>
        )}
        <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
          {data?.map((c) => (
            <Link key={c.id} to={`/collections/${c.id}`} className="group block">
              <div className="relative">
                <Mosaic urls={c.coverUrls} className="transition-[filter] group-hover:brightness-[0.98]" />
                {!!c.projects?.length && (
                  <div className="absolute bottom-3 left-3 flex flex-wrap gap-1">
                    {c.projects.map((p) => (
                      <span key={p.id} className="glass-chip inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-ink-2">
                        <FolderIcon size={12} /> {p.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-3 px-0.5">
                <div className="text-[16px] font-semibold tracking-[-0.01em]">{c.name}</div>
                <div className="text-[14px] text-muted">{c.count} saved</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} width={440} labelledBy="new-collection-title">
        <form
          className="space-y-4 p-7"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            await api("/api/collections", { method: "POST", body: JSON.stringify({ name: name.trim() }) });
            setName("");
            setOpen(false);
            refresh();
          }}
        >
          <h2 id="new-collection-title" className="text-[20px] font-semibold tracking-tight">
            New collection
          </h2>
          <input
            aria-labelledby="new-collection-title"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Onboarding ideas"
            className="glass-well h-11 w-full rounded-xl px-4 text-[14px] focus:bg-white focus:ring-2 ring-ink/10"
          />
          <div className="flex justify-end">
            <Button variant="primary" disabled={!name.trim()}>
              Create
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function CollectionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: cols, refresh: refreshCols } = useApi<Collection[]>("/api/collections");
  const { data: projects } = useApi<Project[]>("/api/projects");
  const { data } = useApi<{ total: number; items: Item[] }>(`/api/items?collection=${id}&limit=200`);
  const [tab, setTab] = useState<"screens" | "elements">("screens");
  const col = cols?.find((c) => c.id === id);
  const screens = data?.items.filter((i) => i.kind === "screen") ?? [];
  const elements = data?.items.filter((i) => i.kind !== "screen") ?? [];
  const current = tab === "screens" && (screens.length || !elements.length) ? "screens" : "elements";

  return (
    <div className="pb-24 pt-8">
      <div className="mb-6 flex items-center gap-1.5 text-[13px] text-muted">
        <Link to="/collections" className="hover:text-ink">
          Collections
        </Link>
        <span>›</span>
        <span className="text-ink">{col?.name}</span>
      </div>
      <div className="flex items-start gap-4">
        <div className="tile grid h-[84px] w-[84px] place-items-center rounded-[22px]">
          <BookmarkIcon size={32} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[16px] font-medium leading-tight ">{col?.name ?? "Collection"}</h1>
          <p className="text-grey mt-0.5 text-[13px]">{data?.total ?? 0} saved</p>
          {!!col?.projects?.length && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {col.projects.map((p) => (
                <Link key={p.id} to={`/projects/${p.slug}`} className="glass inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium">
                  <FolderIcon size={13} /> {p.name}
                </Link>
              ))}
            </div>
          )}
        </div>
        <Menu
          width={260}
          trigger={() => (
            <Button variant="glass">
              <FolderIcon size={16} /> Add to project
            </Button>
          )}
        >
          {(close) => (
            <>
              <div className="px-3 pb-1.5 pt-1 text-xs font-medium text-muted">Projects</div>
              {!projects?.length && (
                <MenuItem onClick={() => (close(), navigate("/projects"))} icon={<PlusIcon size={16} />}>
                  Create a project first
                </MenuItem>
              )}
              {projects?.map((p) => {
                const inIt = !!col?.projects?.some((x) => x.id === p.id);
                return (
                  <MenuItem
                    key={p.id}
                    checked={inIt}
                    onClick={async () => {
                      close();
                      await api(inIt ? `/api/projects/${p.id}/collections/${id}` : `/api/projects/${p.id}/collections`, {
                        method: inIt ? "DELETE" : "POST",
                        ...(inIt ? {} : { body: JSON.stringify({ collectionId: id }) }),
                      });
                      toast(inIt ? `Removed from ${p.name}` : `Added to ${p.name}`);
                      refreshCols();
                    }}
                  >
                    {p.name}
                  </MenuItem>
                );
              })}
            </>
          )}
        </Menu>
        <Menu
          width={220}
          trigger={() => (
            <IconButton label="More" className="glass">
              <MoreIcon size={18} />
            </IconButton>
          )}
        >
          {(close) => (
            <MenuItem
              danger
              icon={<TrashIcon size={16} />}
              onClick={async () => {
                close();
                if (!confirm("Delete this collection? Saved items stay in the library.")) return;
                await api(`/api/collections/${id}`, { method: "DELETE" });
                toast("Collection deleted");
                navigate("/collections");
              }}
            >
              Delete collection
            </MenuItem>
          )}
        </Menu>
      </div>
      <div className="mt-10">
        <Tabs
          value={current}
          onChange={setTab}
          options={[
            { value: "screens", label: "Screens", count: screens.length },
            { value: "elements", label: "UI Elements", count: elements.length },
          ]}
        />
      </div>
      <div className="pt-6">
        {!data && <GridSkeleton />}
        {data && !data.items.length && <Empty title="Nothing saved yet">Open any screen and use Save to add it here.</Empty>}
        {current === "screens" && screens.length > 0 && <ScreenGrid items={screens} />}
        {current === "elements" && elements.length > 0 && <ElementGrid items={elements} />}
      </div>
    </div>
  );
}
