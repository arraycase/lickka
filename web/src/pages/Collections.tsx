import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, fileUrl, type Collection, type Item } from "../api";
import { ElementGrid, GridSkeleton, ScreenGrid } from "../components/cards";
import { BookmarkIcon, MoreIcon, PlusIcon, TrashIcon } from "../components/icons";
import { Button, Dialog, Empty, IconButton, Menu, MenuItem, Tabs, toast } from "../components/ui";
import { useApi } from "../hooks";

export default function CollectionsPage() {
  const { data, refresh } = useApi<Collection[]>("/api/collections");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  return (
    <div className="pb-24 pt-10">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-semibold tracking-[-0.025em]">Collections</h1>
          <p className="mt-1 text-[15px] text-muted">Boards of saved screens and UI elements. Agents can save here too.</p>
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
              <div className="grid aspect-[16/11] grid-cols-2 grid-rows-2 gap-1.5 overflow-hidden rounded-3xl bg-surface p-1.5 transition-colors group-hover:bg-surface-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="overflow-hidden rounded-[18px] bg-white/70">
                    {c.coverUrls[i] && <img src={fileUrl(c.coverUrls[i])} alt="" className="h-full w-full object-cover object-top" />}
                  </div>
                ))}
              </div>
              <div className="mt-3 px-0.5">
                <div className="text-[15px] font-semibold">{c.name}</div>
                <div className="text-[13px] text-muted">{c.count} saved</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} width={440}>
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
          <div className="text-[20px] font-semibold tracking-tight">New collection</div>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Onboarding ideas"
            className="h-11 w-full rounded-xl bg-surface px-4 text-[14px] outline-none focus:bg-white focus:ring-2 ring-ink/10"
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
  const { data: cols } = useApi<Collection[]>("/api/collections");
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
        <div className="grid h-[84px] w-[84px] place-items-center rounded-[20px] bg-surface">
          <BookmarkIcon size={32} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.025em]">{col?.name ?? "Collection"}</h1>
          <p className="mt-1 text-[15px] text-muted">{data?.total ?? 0} saved</p>
        </div>
        <Menu
          width={220}
          trigger={() => (
            <IconButton label="More" className="bg-surface">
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
      <div className="mt-10 border-b border-line">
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
