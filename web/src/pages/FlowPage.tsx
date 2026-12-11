import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, fileUrl, type FlowDetail } from "../api";
import { frameOf } from "../components/cards";
import { useViewingPlatform } from "../components/SearchPalette";
import { ArrowRight, ChevronLeft, ChevronRight, EditIcon, MoreIcon, TrashIcon } from "../components/icons";
import { AppIcon, IconButton, Menu, MenuItem, Tag, cx, toast } from "../components/ui";
import { useApi } from "../hooks";
import { useModal } from "../modal";
import { PLATFORM_LABEL, label } from "../taxonomy";

export default function FlowPage() {
  const { id } = useParams();
  const { data, refresh } = useApi<FlowDetail>(`/api/flows/${id}`);
  useViewingPlatform(data?.flow.platform);
  const modal = useModal();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<number | null>(null);

  if (!data)
    return (
      <div className="pt-10">
        <div className="skeleton h-8 w-64 rounded" />
        <div className="mt-10 flex gap-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton aspect-[0.46] w-56 rounded-[22px]" />
          ))}
        </div>
      </div>
    );

  const { flow, source, steps } = data;
  const ids = steps.map((s) => s.item.id);
  const desktop = steps.length > 0 && frameOf(steps[0].item).device !== "phone";

  const saveSteps = async (itemIds: string[], actions: Array<string | null>) => {
    await api(`/api/flows/${flow.id}`, { method: "PATCH", body: JSON.stringify({ itemIds, actions }) });
    refresh();
  };
  const move = (i: number, d: -1 | 1) => {
    const order = [...steps];
    const [s] = order.splice(i, 1);
    order.splice(i + d, 0, s);
    saveSteps(order.map((x) => x.item.id), order.map((x) => x.action));
  };

  return (
    <div className="pb-24 pt-8">
      <div className="mb-6 flex items-center gap-1.5 text-[13px] text-muted">
        <Link to={`/app/${source.id}/flows`} className="flex items-center gap-1.5 hover:text-ink">
          <AppIcon url={source.iconUrl} name={source.name} size={18} />
          {source.name}
        </Link>
        <span>›</span>
        <span>Flows</span>
      </div>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[16px] font-medium leading-tight ">{flow.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {flow.type && <Tag>{label(flow.type)}</Tag>}
            <Tag>{PLATFORM_LABEL[flow.platform] ?? flow.platform}</Tag>
            <span className="ml-1 text-[13px] text-muted">{steps.length} screens</span>
          </div>
          {flow.description && <p className="mt-3 max-w-2xl text-[14px] text-muted">{flow.description}</p>}
        </div>
        <Menu
          width={200}
          trigger={() => (
            <IconButton label="More" className="glass">
              <MoreIcon size={18} />
            </IconButton>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={<EditIcon size={16} />}
                onClick={async () => {
                  close();
                  const name = prompt("Flow name", flow.name);
                  if (!name) return;
                  await api(`/api/flows/${flow.id}`, { method: "PATCH", body: JSON.stringify({ name }) });
                  refresh();
                }}
              >
                Rename
              </MenuItem>
              <MenuItem
                danger
                icon={<TrashIcon size={16} />}
                onClick={async () => {
                  close();
                  if (!confirm("Delete this flow? (Screens are kept.)")) return;
                  await api(`/api/flows/${flow.id}`, { method: "DELETE" });
                  toast("Flow deleted");
                  navigate(`/app/${source.id}/flows`);
                }}
              >
                Delete flow
              </MenuItem>
            </>
          )}
        </Menu>
      </div>

      <div className="-mx-4 mt-10 overflow-x-auto px-4 pb-6 sm:-mx-8 sm:px-8">
        <div className="flex items-start gap-3">
          {steps.map((s, i) => (
            <div key={s.item.id} className="flex shrink-0 items-start gap-3">
              {i > 0 && (
                <div className={cx("flex shrink-0 items-center text-faint", desktop ? "mt-[200px]" : "mt-[230px]")}>
                  <ArrowRight size={22} />
                </div>
              )}
              <div className={cx("group", desktop ? "w-[560px]" : "w-[240px]")}>
                <button
                  type="button"
                  aria-label={`Open step ${i + 1}${s.action ? `: ${s.action}` : ""}`}
                  onClick={() => modal.open(s.item.id, ids)}
                  style={{ aspectRatio: String(frameOf(s.item).aspect) }}
                  className={cx(
                    "block w-full cursor-zoom-in overflow-hidden border border-black/[0.07] bg-white transition-shadow hover:shadow-[0_6px_24px_rgba(0,0,0,0.10)]",
                    desktop ? "rounded-xl" : "rounded-[22px]",
                  )}
                >
                  <img src={fileUrl(s.item.thumbUrl)} alt="" className="block w-full" />
                </button>
                <div className="mt-3 flex items-start gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-semibold text-white">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    {editing === i ? (
                      <input
                        autoFocus
                        aria-label={`Note for step ${i + 1}`}
                        defaultValue={s.action ?? ""}
                        placeholder="What happens here, e.g. Tap “Continue”"
                        onBlur={(e) => {
                          setEditing(null);
                          const actions = steps.map((x, j) => (j === i ? e.target.value || null : x.action));
                          saveSteps(ids, actions);
                        }}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        className="glass-well h-7 w-full rounded-lg px-2 text-[13px]"
                      />
                    ) : (
                      <button onClick={() => setEditing(i)} className="text-left text-[13px] leading-snug text-ink-2 hover:text-ink">
                        {s.action || <span className="text-faint">{label(s.item.patterns[0] ?? s.item.type) || "Add a step note"}</span>}
                      </button>
                    )}
                  </div>
                  <div className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <button disabled={i === 0} onClick={() => move(i, -1)} className="grid h-6 w-6 place-items-center rounded-full text-muted hover:bg-black/[0.05] disabled:opacity-30" title="Move left" aria-label={`Move step ${i + 1} earlier`}>
                      <ChevronLeft size={15} />
                    </button>
                    <button disabled={i === steps.length - 1} onClick={() => move(i, 1)} className="grid h-6 w-6 place-items-center rounded-full text-muted hover:bg-black/[0.05] disabled:opacity-30" title="Move right" aria-label={`Move step ${i + 1} later`}>
                      <ChevronRight size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
