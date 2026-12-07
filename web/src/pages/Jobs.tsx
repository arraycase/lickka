import { Link } from "react-router";
import { api, type Job } from "../api";
import { Button, Empty, Pill } from "../components/ui";
import { useApi } from "../hooks";

const tone = (s: Job["status"]) => (s === "done" ? "green" : s === "failed" ? "red" : s === "running" ? "indigo" : "zinc");

function describe(j: Job) {
  const p = j.payload;
  if (j.type === "capture_website") return `Capture website · ${p.url}`;
  if (j.type === "import_image") return `Import image · ${p.url}`;
  if (j.type === "process_upload") return `Process upload · ${p.filename}`;
  if (j.type === "enrich") return `Tag & embed · ${p.itemId}`;
  return j.type;
}

function resultLink(j: Job) {
  const r = j.result ?? {};
  if (r.screens?.[0]) return `/item/${r.screens[0]}`;
  if (r.created?.[0]) return `/item/${r.created[0]}`;
  if (r.itemId) return `/item/${r.itemId}`;
  if (j.type === "enrich") return `/item/${j.payload.itemId}`;
  return null;
}

export default function JobsPage() {
  const { data, refresh } = useApi<Job[]>("/api/jobs?limit=100", { pollMs: 2500 });
  if (!data) return <div className="text-sm text-zinc-500">Loading…</div>;
  const active = data.filter((j) => j.status === "queued" || j.status === "running").length;
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Jobs</h1>
        {active > 0 && <Pill tone="indigo">{active} active</Pill>}
        <Button
          className="ml-auto"
          onClick={async () => {
            const r = await api<{ queued: number }>("/api/retag-untagged", { method: "POST" });
            alert(`${r.queued} screens queued for tagging`);
            refresh();
          }}
        >
          Tag untagged screens
        </Button>
      </div>
      {!data.length ? (
        <Empty title="No jobs yet">Jobs appear when you add references.</Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          {data.map((j) => {
            const link = resultLink(j);
            return (
              <div key={j.id} className="flex items-center gap-3 border-b border-zinc-100 px-4 py-3 text-sm last:border-0">
                <Pill tone={tone(j.status)}>{j.status}</Pill>
                <div className="min-w-0 flex-1">
                  <div className="truncate">{describe(j)}</div>
                  {(j.progress || j.error) && (
                    <div className={j.error && j.status === "failed" ? "truncate text-xs text-red-600" : "truncate text-xs text-zinc-500"}>
                      {j.status === "failed" ? j.error : j.progress}
                    </div>
                  )}
                </div>
                <div className="hidden text-xs text-zinc-400 sm:block">{new Date(j.createdAt).toLocaleTimeString()}</div>
                {j.status === "done" && link && (
                  <Link to={link} className="text-xs font-medium text-indigo-600">Open</Link>
                )}
                {j.status === "failed" && (
                  <Button
                    onClick={async () => {
                      await api(`/api/jobs/${j.id}/retry`, { method: "POST" });
                      refresh();
                    }}
                  >
                    Retry
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
