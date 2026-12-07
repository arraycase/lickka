import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, fileUrl, type Collection, type Item } from "../api";
import { Button, Empty, Grid } from "../components/ui";
import { useApi } from "../hooks";

export default function CollectionsPage() {
  const { data, refresh } = useApi<Collection[]>("/api/collections");
  const [name, setName] = useState("");
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Collections</h1>
        <form
          className="ml-auto flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            await api("/api/collections", { method: "POST", body: JSON.stringify({ name: name.trim() }) });
            setName("");
            refresh();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New collection"
            className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm outline-none focus:border-zinc-400"
          />
          <Button variant="primary">Create</Button>
        </form>
      </div>
      {data && !data.length && <Empty title="No collections yet">Save references from any item page into boards like “Onboarding ideas”.</Empty>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {data?.map((c) => (
          <Link key={c.id} to={`/collections/${c.id}`} className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition hover:shadow-md">
            <div className="aspect-[16/10] overflow-hidden bg-zinc-100">
              {c.coverUrl && <img src={fileUrl(c.coverUrl)} className="w-full object-cover object-top" />}
            </div>
            <div className="p-3">
              <div className="font-medium">{c.name}</div>
              <div className="text-xs text-zinc-500">{c.count} items</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function CollectionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: cols } = useApi<Collection[]>("/api/collections");
  const { data } = useApi<{ total: number; items: Item[] }>(`/api/items?collection=${id}&limit=200`);
  const col = cols?.find((c) => c.id === id);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{col?.name ?? "Collection"}</h1>
        <span className="text-sm text-zinc-500">{data?.total ?? 0} items</span>
        <Button
          variant="danger"
          className="ml-auto"
          onClick={async () => {
            if (!confirm("Delete this collection? (Items stay in the library.)")) return;
            await api(`/api/collections/${id}`, { method: "DELETE" });
            navigate("/collections");
          }}
        >
          Delete collection
        </Button>
      </div>
      {data && (data.items.length ? <Grid items={data.items} /> : <Empty title="Empty collection" />)}
    </div>
  );
}
