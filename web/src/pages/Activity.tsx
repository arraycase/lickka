import { api, type Job } from "../api";
import { Button, Empty, Spinner, cx, toast } from "../components/ui";
import { useApi } from "../hooks";
import { useModal } from "../modal";

function describe(j: Job) {
  const p = j.payload;
  if (j.type === "capture_website") return { title: "Capture website", detail: p.url };
  if (j.type === "import_image") return { title: "Import image", detail: p.url };
  if (j.type === "process_upload") return { title: "Process screenshot", detail: p.filename };
  if (j.type === "enrich") return { title: "Tag & index", detail: p.itemId };
  return { title: j.type, detail: "" };
}

function resultItem(j: Job): string | null {
  const r = j.result ?? {};
  return r.screens?.[0] ?? r.created?.[0] ?? r.itemId ?? r.duplicateOf ?? (j.type === "enrich" ? j.payload.itemId : null);
}

const dot = (s: Job["status"]) =>
  s === "done" ? "bg-emerald-500" : s === "failed" ? "bg-red-500" : s === "running" ? "bg-ink" : "bg-line-2";

export default function ActivityPage() {
  const { data, refresh } = useApi<Job[]>("/api/jobs?limit=150", { pollMs: 2500 });
  const modal = useModal();
  const active = data?.filter((j) => j.status === "queued" || j.status === "running").length ?? 0;
  const failed = data?.filter((j) => j.status === "failed").length ?? 0;

  return (
    <div className="mx-auto max-w-4xl pb-24 pt-10">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-semibold tracking-[-0.025em]">Activity</h1>
          <p className="mt-1 text-[15px] text-muted">
            {active ? `${active} running or queued` : "All caught up"}
            {failed ? ` · ${failed} failed` : ""}
          </p>
        </div>
        <Button
          onClick={async () => {
            const r = await api<{ queued: number }>("/api/retag-untagged", { method: "POST" });
            toast(`${r.queued} screens queued for tagging`);
            refresh();
          }}
        >
          Tag untagged screens
        </Button>
      </div>
      <div className="mt-8">
        {!data && <Spinner />}
        {data && !data.length && <Empty title="Nothing yet">Captures, imports and uploads show up here while they run.</Empty>}
        {data && data.length > 0 && (
          <div className="divide-y divide-line overflow-hidden rounded-3xl border border-line">
            {data.map((j) => {
              const d = describe(j);
              const item = resultItem(j);
              return (
                <div key={j.id} className="flex items-center gap-4 px-5 py-3.5">
                  <span className={cx("h-2 w-2 shrink-0 rounded-full", dot(j.status), j.status === "running" && "animate-pulse")} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[14px] font-medium">{d.title}</span>
                      <span className="truncate text-[13px] text-muted">{d.detail}</span>
                    </div>
                    {(j.progress || (j.status === "failed" && j.error)) && (
                      <div className={cx("mt-0.5 truncate text-xs", j.status === "failed" ? "text-red-600" : "text-muted")}>
                        {j.status === "failed" ? j.error : j.progress}
                      </div>
                    )}
                  </div>
                  <span className="hidden text-xs tabular-nums text-faint sm:block">
                    {new Date(j.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  {j.status === "done" && item && (
                    <Button size="sm" onClick={() => modal.open(item)}>
                      View
                    </Button>
                  )}
                  {j.status === "failed" && (
                    <Button
                      size="sm"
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
    </div>
  );
}
