import { Link, useNavigate, useParams } from "react-router";
import { api, fileUrl, type Capture, type Item, type Source } from "../api";
import { Button, Empty, fidelityTone, Grid, Pill } from "../components/ui";
import { useApi } from "../hooks";

export default function SourcesPage() {
  const { data } = useApi<Source[]>("/api/sources");
  if (!data) return <div className="text-sm text-zinc-500">Loading…</div>;
  if (!data.length) return <Empty title="No sources yet">Captured websites, image pages and uploads appear here.</Empty>;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold tracking-tight">Sources</h1>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {data.map((s) => (
          <Link
            key={s.id}
            to={`/sources/${s.id}`}
            className="group overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="aspect-[16/10] overflow-hidden bg-zinc-100">
              {s.coverUrl && <img src={fileUrl(s.coverUrl)} className="w-full object-cover object-top" loading="lazy" />}
            </div>
            <div className="space-y-1.5 p-3">
              <div className="line-clamp-1 font-medium">{s.name}</div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                <Pill>{s.kind}</Pill>
                <Pill tone={fidelityTone(s.fidelity)}>{s.fidelity}</Pill>
                <span>{s.screens} screens · {s.total} items</span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function SourcePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data } = useApi<{ source: Source; captures: Capture[]; screens: Item[] }>(`/api/sources/${id}`);
  if (!data) return <div className="text-sm text-zinc-500">Loading…</div>;
  const { source, captures, screens } = data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">{source.name}</h1>
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-zinc-500">
            <Pill>{source.kind}</Pill>
            <Pill>{source.platform}</Pill>
            <Pill tone={fidelityTone(source.fidelity)}>{source.fidelity}</Pill>
            {source.url && (
              <a href={source.url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
                {source.url}
              </a>
            )}
          </div>
          {source.meta?.description && <p className="max-w-2xl text-sm text-zinc-600">{source.meta.description}</p>}
        </div>
        <div className="ml-auto flex gap-2">
          {source.kind === "website" && source.url && (
            <Button
              onClick={async () => {
                await api("/api/captures", { method: "POST", body: JSON.stringify({ kind: "website", urls: [captures[0]?.pageUrl ?? source.url] }) });
                navigate("/jobs");
              }}
            >
              Re-capture
            </Button>
          )}
          <Button
            variant="danger"
            onClick={async () => {
              if (!confirm(`Delete "${source.name}" and everything captured from it?`)) return;
              await api(`/api/sources/${source.id}`, { method: "DELETE" });
              navigate("/sources");
            }}
          >
            Delete source
          </Button>
        </div>
      </div>
      {screens.length ? <Grid items={screens} /> : <Empty title="No screens yet" />}
    </div>
  );
}
