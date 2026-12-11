import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, fileUrl, qs, type App, type Collection, type Project } from "../api";
import { AppGrid, GridSkeleton, Mosaic, PagedItems } from "../components/cards";
import { CheckIcon, CopyIcon, EditIcon, FolderIcon, MoreIcon, PlugIcon, PlusIcon, TrashIcon } from "../components/icons";
import { AppIcon, Button, Dialog, Empty, IconButton, Menu, MenuItem, Tabs, cx, toast } from "../components/ui";
import { copy, useApi } from "../hooks";

const mcpUrl = (slug: string) => `${location.origin}/mcp/${slug}`;

/* ------------------------------------------------------------ list */

export default function ProjectsPage() {
  const { data, refresh } = useApi<Project[]>("/api/projects");
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  return (
    <div className="pb-24 pt-[21px]">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[16px] font-medium ">Projects</h1>
          <p className="text-grey mt-0.5 max-w-2xl text-[13px]">
            Group collections and apps for one product. Point an agent at a project and it only uses those references, guided by the
            project brief.
          </p>
        </div>
        <Button variant="primary" onClick={() => setEditing("new")}>
          <PlusIcon size={17} /> New project
        </Button>
      </div>
      <div className="mt-10">
        {!data && <GridSkeleton kind="card" n={3} />}
        {data && !data.length && (
          <Empty
            title="No projects yet"
            action={
              <Button variant="primary" size="lg" onClick={() => setEditing("new")}>
                <PlusIcon size={18} /> New project
              </Button>
            }
          >
            A project bundles collections such as “Onboarding ideas” and “Pricing pages” with a brief, and gives agents their own MCP
            address that sees only those references.
          </Empty>
        )}
        <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
          {data?.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </div>
      </div>
      <ProjectDialog
        open={editing !== null}
        project={editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={() => (setEditing(null), refresh())}
      />
    </div>
  );
}

function ProjectCard({ project: p }: { project: Project }) {
  return (
    <Link to={`/projects/${p.slug}`} className="group block min-w-0">
      <div className="relative">
        <Mosaic urls={p.coverUrls} className="transition-[filter] group-hover:brightness-[0.98]" />
        <span className="glass-chip absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] text-ink-2">
          <PlugIcon size={12} /> /mcp/{p.slug}
        </span>
      </div>
      <div className="mt-3 px-0.5">
        <div className="text-[16px] font-semibold tracking-[-0.01em]">{p.name}</div>
        <div className="truncate text-[14px] text-muted">
          {[
            `${p.collections.length} ${p.collections.length === 1 ? "collection" : "collections"}`,
            p.apps.length ? `${p.apps.length} ${p.apps.length === 1 ? "app" : "apps"}` : null,
            `${p.screens + p.elements} references`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </div>
    </Link>
  );
}

/* ------------------------------------------------------------ detail */

type ProjectTab = "collections" | "screens" | "sections" | "ui-elements" | "apps";

export function ProjectPage() {
  const { ref, tab: tabParam } = useParams();
  const navigate = useNavigate();
  const { data: p, refresh, error } = useApi<Project>(`/api/projects/${ref}`);
  const [editOpen, setEditOpen] = useState(false);
  const tabs: ProjectTab[] = ["collections", "screens", "sections", "ui-elements", "apps"];
  const tab: ProjectTab = tabs.includes(tabParam as ProjectTab) ? (tabParam as ProjectTab) : "collections";

  if (error) return <div className="pt-10"><Empty title="Project not found" /></div>;
  if (!p)
    return (
      <div className="pt-10">
        <div className="skeleton h-9 w-64 rounded-lg" />
        <div className="mt-10"><GridSkeleton kind="card" n={3} /></div>
      </div>
    );

  const scope = qs({ project: p.slug });
  return (
    <div className="pb-24 pt-8">
      <div className="mb-6 flex items-center gap-1.5 text-[13px] text-muted">
        <Link to="/projects" className="hover:text-ink">
          Projects
        </Link>
        <span>›</span>
        <span className="text-ink">{p.name}</span>
      </div>

      <div className="flex items-start gap-5">
        <div className="btn-ink grid h-[84px] w-[84px] shrink-0 place-items-center rounded-[22px] text-white">
          <FolderIcon size={34} strokeWidth={1.5} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[16px] font-medium leading-tight ">{p.name}</h1>
          {p.description && <p className="mt-1 text-[16px] text-muted">{p.description}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5 text-[13px] text-muted">
            <span>{plural(p.collections.length, "collection")}</span>·<span>{plural(p.apps.length, "app")}</span>·
            <span>{plural(p.screens, "screen")}</span>·<span>{plural(p.elements, "UI element & section", "UI elements & sections")}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="glass" onClick={() => setEditOpen(true)}>
            <EditIcon size={16} /> Edit
          </Button>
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
                  if (!confirm(`Delete the project “${p.name}”? Its collections and references stay in the library.`)) return;
                  await api(`/api/projects/${p.id}`, { method: "DELETE" });
                  toast("Project deleted");
                  navigate("/projects");
                }}
              >
                Delete project
              </MenuItem>
            )}
          </Menu>
        </div>
      </div>

      <div className="mt-8 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <AgentAccess slug={p.slug} />
        <div className="tile rounded-[24px] p-5">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-semibold">Brief for agents</div>
            <button onClick={() => setEditOpen(true)} className="text-[13px] font-medium text-muted hover:text-ink">
              {p.brief ? "Edit" : "Add"}
            </button>
          </div>
          {p.brief ? (
            <p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-[14px] leading-relaxed text-ink-2">{p.brief}</p>
          ) : (
            <p className="mt-2 text-[14px] leading-relaxed text-muted">
              Tell agents what this product is and what to look for: audience, tone, platforms, styles to prefer or avoid. It is sent as the
              MCP server's instructions.
            </p>
          )}
        </div>
      </div>

      <div className="mt-10">
        <Tabs
          value={tab}
          onChange={(t) => navigate(`/projects/${p.slug}${t === "collections" ? "" : "/" + t}`)}
          options={[
            { value: "collections", label: "Collections", count: p.collections.length },
            { value: "screens", label: "Screens" },
            { value: "sections", label: "Sections" },
            { value: "ui-elements", label: "UI Elements" },
            { value: "apps", label: "Apps & Sites", count: p.apps.length },
          ]}
        />
      </div>

      <div className="pt-8">
        {tab === "collections" && <ProjectCollections project={p} onChange={refresh} />}
        {tab === "screens" && (
          <PagedItems key="s" path={`/api/items${scope}&kind=screen`} as="screens" empty={<Empty title="No screens in this project yet">Save screens to one of its collections, or add an app.</Empty>} />
        )}
        {tab === "sections" && (
          <PagedItems key="x" path={`/api/items${scope}&kind=section`} as="elements" empty={<Empty title="No sections yet">Save page sections (hero, pricing, footer…) to one of its collections.</Empty>} />
        )}
        {tab === "ui-elements" && (
          <PagedItems key="c" path={`/api/items${scope}&kind=component`} as="elements" empty={<Empty title="No UI elements yet" />} />
        )}
        {tab === "apps" && <ProjectApps project={p} onEdit={() => setEditOpen(true)} />}
      </div>

      <ProjectDialog open={editOpen} project={p} onClose={() => setEditOpen(false)} onSaved={(slug) => (setEditOpen(false), slug !== p.slug ? navigate(`/projects/${slug}`) : refresh())} />
    </div>
  );
}

function AgentAccess({ slug }: { slug: string }) {
  const url = mcpUrl(slug);
  const cmd = `claude mcp add --transport http ${slug} ${url}`;
  const [copied, setCopied] = useState<string | null>(null);
  const doCopy = (what: string, text: string) => {
    copy(text);
    setCopied(what);
    setTimeout(() => setCopied(null), 1200);
  };
  return (
    <div className="glass-dark relative overflow-hidden rounded-[24px] p-5">
      <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(124,108,255,0.45),transparent_70%)]" />
      <div className="relative">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <PlugIcon size={15} /> Agent access (MCP)
        </div>
        <p className="mt-1 text-[13px] text-white/60">Agents connected here only see this project's references and get its brief.</p>
        <div className="mt-4 space-y-2">
          {[
            ["url", url],
            ["cmd", cmd],
          ].map(([k, v]) => (
            <button
              key={k}
              onClick={() => doCopy(k, v)}
              className="flex w-full items-center gap-3 rounded-[14px] bg-white/[0.08] px-3.5 py-2.5 text-left font-mono text-[12px] text-white/90 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] hover:bg-white/[0.12]"
            >
              <span className="min-w-0 flex-1 truncate">{v}</span>
              {copied === k ? <CheckIcon size={15} /> : <CopyIcon size={15} className="text-white/60" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ProjectCollections({ project: p, onChange }: { project: Project; onChange: () => void }) {
  const { data: all } = useApi<Collection[]>("/api/collections");
  const mine = (all ?? []).filter((c) => p.collections.some((x) => x.id === c.id));
  const others = (all ?? []).filter((c) => !p.collections.some((x) => x.id === c.id));
  const [newName, setNewName] = useState("");

  const add = async (id: string) => {
    await api(`/api/projects/${p.id}/collections`, { method: "POST", body: JSON.stringify({ collectionId: id }) });
    onChange();
  };
  const remove = async (id: string) => {
    await api(`/api/projects/${p.id}/collections/${id}`, { method: "DELETE" });
    onChange();
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-end gap-2">
        <Menu
          width={300}
          trigger={() => (
            <Button variant="glass">
              <PlusIcon size={16} /> Add collection
            </Button>
          )}
        >
          {(close) => (
            <>
              <div className="px-3 pb-1.5 pt-1 text-xs font-medium text-muted">Add an existing collection</div>
              {others.length === 0 && <div className="px-3 py-2 text-[13px] text-muted">All collections are in this project.</div>}
              {others.map((c) => (
                <MenuItem key={c.id} onClick={() => (add(c.id), close())}>
                  {c.name} <span className="text-muted">· {c.count}</span>
                </MenuItem>
              ))}
              <form
                className="mt-1 flex items-center gap-1.5 border-t border-black/[0.06] p-1.5 pt-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newName.trim()) return;
                  await api("/api/collections", { method: "POST", body: JSON.stringify({ name: newName.trim(), projectId: p.id }) });
                  setNewName("");
                  close();
                  onChange();
                }}
              >
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="New collection…"
                  aria-label="New collection name"
                  className="glass-well h-8 min-w-0 flex-1 rounded-lg px-2.5 text-[13px] placeholder:text-faint"
                />
                <button type="submit" aria-label="Create collection" className="btn-ink grid h-8 w-8 place-items-center rounded-lg text-white">
                  <PlusIcon size={15} />
                </button>
              </form>
            </>
          )}
        </Menu>
      </div>
      {mine.length === 0 ? (
        <Empty title="No collections in this project">Add collections you already have, or create one here. Anything saved into them becomes part of the project.</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
          {mine.map((c) => (
            <div key={c.id} className="group relative">
              <Link to={`/collections/${c.id}`} className="block">
                <Mosaic urls={c.coverUrls} className="transition-[filter] group-hover:brightness-[0.98]" />
                <div className="mt-3 px-0.5">
                  <div className="text-[16px] font-semibold tracking-[-0.01em]">{c.name}</div>
                  <div className="text-[14px] text-muted">{c.count} saved</div>
                </div>
              </Link>
              <button
                type="button"
                aria-label={`Remove ${c.name} from project`}
                onClick={() => remove(c.id)}
                className="glass-chip absolute right-3 top-3 rounded-full px-3 py-1.5 text-[12px] font-medium opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              >
                Remove from project
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProjectApps({ project: p, onEdit }: { project: Project; onEdit: () => void }) {
  const { data } = useApi<{ apps: App[] }>(`/api/apps${qs({ project: p.slug, limit: 100 })}`);
  if (!data) return <GridSkeleton kind="card" n={3} />;
  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-4">
        <p className="text-[13px] text-muted">
          Apps pinned to the project (every screen and section of theirs is in scope), plus the apps of anything saved in its collections.
        </p>
        <Button variant="glass" onClick={onEdit}>
          <EditIcon size={15} /> Choose apps
        </Button>
      </div>
      {data.apps.length ? <AppGrid apps={data.apps} /> : <Empty title="No apps yet" />}
    </div>
  );
}

/* ------------------------------------------------------------ create / edit */

function ProjectDialog({
  open,
  project,
  onClose,
  onSaved,
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
  onSaved: (slug: string) => void;
}) {
  const { data: cols } = useApi<Collection[]>(open ? "/api/collections" : null);
  const { data: apps } = useApi<{ apps: App[] }>(open ? "/api/apps?limit=200&sort=name" : null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [brief, setBrief] = useState("");
  const [colIds, setColIds] = useState<string[]>([]);
  const [appIds, setAppIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(project?.name ?? "");
    setDescription(project?.description ?? "");
    setBrief(project?.brief ?? "");
    setColIds(project?.collections.map((c) => c.id) ?? []);
    setAppIds(project?.apps.map((a) => a.id) ?? []);
  }, [open, project]);

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const field = "glass-well w-full rounded-[14px] px-4 text-[14px] placeholder:text-faint focus:bg-white focus:ring-2 ring-ink/10";

  return (
    <Dialog open={open} onClose={onClose} width={720} labelledBy="project-dialog-title">
      <form
        className="flex max-h-[84vh] flex-col"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          try {
            const body = JSON.stringify({ name: name.trim(), description: description.trim() || null, brief: brief.trim() || null, collectionIds: colIds, sourceIds: appIds });
            const r = project
              ? await api<Project>(`/api/projects/${project.id}`, { method: "PATCH", body })
              : await api<{ slug: string }>("/api/projects", { method: "POST", body });
            toast(project ? "Project saved" : "Project created");
            onSaved(r.slug);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="px-7 pb-4 pt-7">
          <h2 id="project-dialog-title" className="text-[22px] font-semibold tracking-tight">
            {project ? "Edit project" : "New project"}
          </h2>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-7 pb-2">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium">Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fintech app" className={cx(field, "h-11")} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium">Description</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One line about the product" className={cx(field, "h-11")} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium">Brief for agents</span>
            <textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              rows={4}
              placeholder={"Who it's for, platforms, tone and style to aim for, things to avoid.\ne.g. iOS-first B2B payments app. Calm, trustworthy, light UI with one accent colour. Prefer real-device references."}
              className={cx(field, "py-3 leading-relaxed")}
            />
          </label>
          <div>
            <div className="mb-2 text-[13px] font-medium">Collections</div>
            {!cols?.length && <div className="text-[13px] text-muted">No collections yet. Save references into collections, then add them here.</div>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {cols?.map((c) => {
                const on = colIds.includes(c.id);
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => toggle(colIds, setColIds, c.id)}
                    className={cx("flex items-center gap-2.5 rounded-[16px] p-2 text-left transition", on ? "glass ring-2 ring-ink" : "tile hover:brightness-[0.98]")}
                  >
                    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-[10px] bg-white">
                      {c.coverUrls[0] && <img src={fileUrl(c.coverUrls[0])} alt="" className="h-full w-full object-cover object-top" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{c.name}</span>
                      <span className="block text-[12px] text-muted">{c.count} saved</span>
                    </span>
                    {on && <CheckIcon size={16} className="mr-1 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="mb-2 text-[13px] font-medium">Whole apps & sites <span className="font-normal text-muted">(optional)</span></div>
            <div className="flex flex-wrap gap-2">
              {apps?.apps.map((a) => {
                const on = appIds.includes(a.id);
                return (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => toggle(appIds, setAppIds, a.id)}
                    className={cx("inline-flex h-9 items-center gap-2 rounded-full pl-1.5 pr-3.5 text-[13px] font-medium transition", on ? "btn-ink text-white" : "glass text-ink")}
                  >
                    <AppIcon url={a.iconUrl} name={a.name} size={24} />
                    {a.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-black/[0.06] px-7 py-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!name.trim() || busy}>
            {project ? "Save" : "Create project"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}
