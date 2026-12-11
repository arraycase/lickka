import { useEffect, useState } from "react";
import { api, isGifFile, isVideoFile, uploadFiles, type App } from "../api";
import { useApi } from "../hooks";
import { useTaxonomy } from "../taxonomy";
import { ImageIcon } from "./icons";
import { Button, Dialog, Segmented, Tabs, cx, toast } from "./ui";

export type Tab = "website" | "image" | "upload";

const parseUrls = (s: string) =>
  s
    .split(/\s+/)
    .map((u) => u.trim())
    .filter((u) => u && !u.startsWith("#"));

const field = "glass-well w-full rounded-xl px-3.5 text-[14px] ring-ink/10 placeholder:text-faint focus:bg-white focus:ring-2";
const labelCls = "mb-1.5 block text-[13px] font-medium";

export function AddDialog({
  open,
  onClose,
  defaultApp,
  initialTab,
}: {
  open: boolean;
  onClose: () => void;
  defaultApp?: App | null;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>("website");
  useEffect(() => {
    if (open && initialTab) setTab(initialTab);
    else if (open && defaultApp && defaultApp.platform !== "web") setTab("upload");
  }, [open]);
  return (
    <Dialog open={open} onClose={onClose} width={640} labelledBy="add-dialog-title">
      <div className="px-7 pb-2 pt-6">
        <h2 id="add-dialog-title" className="text-[20px] font-semibold tracking-tight">
          Add references
        </h2>
        <p className="mt-1 text-[13px] text-muted">Only the URLs and files you give here are captured. Work runs in the background.</p>
        <Tabs
          label="What to add"
          className="mt-4 border-b border-line"
          value={tab}
          onChange={setTab}
          options={[
            { value: "website", label: "Website" },
            { value: "image", label: "Image URLs" },
            { value: "upload", label: "Upload screenshots" },
          ]}
        />
      </div>
      <div className="px-7 pb-7 pt-4">
        {tab === "website" && <WebsiteForm onDone={onClose} defaultApp={defaultApp} />}
        {tab === "image" && <ImageForm onDone={onClose} />}
        {tab === "upload" && <UploadForm onDone={onClose} defaultApp={defaultApp} />}
      </div>
    </Dialog>
  );
}

function FlowFields({
  on,
  setOn,
  name,
  setName,
  type,
  setType,
  hint,
}: {
  on: boolean;
  setOn: (v: boolean) => void;
  name: string;
  setName: (v: string) => void;
  type: string;
  setType: (v: string) => void;
  hint: string;
}) {
  const tax = useTaxonomy();
  return (
    <div className="tile rounded-2xl p-4">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block text-[13px] font-medium">Save as a flow</span>
          <span className="block text-xs text-muted">{hint}</span>
        </span>
        <Switch on={on} onChange={setOn} />
      </label>
      {on && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Flow name"
            placeholder="Flow name, e.g. Signup"
            className={cx(field, "h-10 bg-white")}
          />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Flow type" className={cx(field, "h-10 bg-white")}>
            <option value="">Flow type…</option>
            {tax?.flowTypes.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.items.map((i) => (
                  <option key={i.slug} value={i.slug}>
                    {i.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={cx("relative h-6 w-10 shrink-0 rounded-full transition-colors", on ? "bg-ink" : "bg-line-2")}
    >
      <span aria-hidden className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[18px]" : "left-0.5")} />
    </button>
  );
}

function WebsiteForm({ onDone, defaultApp }: { onDone: () => void; defaultApp?: App | null }) {
  const [urls, setUrls] = useState(defaultApp?.platform === "web" && defaultApp.url ? defaultApp.url : "");
  const [viewports, setViewports] = useState<string[]>(["desktop", "mobile"]);
  const [scheme, setScheme] = useState<"light" | "dark" | "both">("light");
  const [uiElements, setUiElements] = useState(false);
  const [asFlow, setAsFlow] = useState(false);
  const [flowName, setFlowName] = useState("");
  const [flowType, setFlowType] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = parseUrls(urls);
  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        // Validate on submit and say what is missing, rather than greying out the button.
        const problem = !list.length
          ? "Add at least one page URL."
          : !viewports.length
            ? "Pick at least one device."
            : asFlow && !flowName.trim()
              ? "Name the flow, or turn off Save as a flow."
              : "";
        setError(problem);
        if (problem) {
          if (!list.length) document.getElementById("add-page-urls")?.focus();
          return;
        }
        setBusy(true);
        try {
          await api("/api/captures", {
            method: "POST",
            body: JSON.stringify({
              kind: "website",
              urls: list,
              viewports,
              colorScheme: scheme,
              uiElements,
              ...(asFlow && flowName.trim() ? { flowName: flowName.trim(), flowType: flowType || undefined } : {}),
            }),
          });
          toast(`Capturing ${list.length} page${list.length === 1 ? "" : "s"} — see Activity`);
          window.dispatchEvent(new Event("jobs-changed"));
          onDone();
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <label htmlFor="add-page-urls" className={labelCls}>
          Page URLs — one per line
        </label>
        <textarea
          id="add-page-urls"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "add-page-urls-error" : undefined}
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          className={cx(field, "h-32 resize-none py-3 font-mono text-[13px]")}
          placeholder={"https://linear.app\nhttps://stripe.com/pricing"}
        />
        {error && (
          <p id="add-page-urls-error" className="mt-1.5 text-[13px] text-red-700">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-6">
        <div>
          <div id="add-devices" className={labelCls}>
            Devices
          </div>
          <div role="group" aria-labelledby="add-devices" className="flex gap-1.5">
            {[
              ["desktop", "Desktop"],
              ["tablet", "iPad"],
              ["mobile", "iPhone"],
            ].map(([v, l]) => {
              const on = viewports.includes(v);
              return (
                <button
                  type="button"
                  key={v}
                  aria-pressed={on}
                  onClick={() => setViewports((p) => (on ? p.filter((x) => x !== v) : [...p, v]))}
                  className={cx("h-9 rounded-full px-3.5 text-[13px] font-medium", on ? "btn-ink text-white" : "glass text-ink-2 hover:text-ink")}
                >
                  {l}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <div className={labelCls} aria-hidden>
            Appearance
          </div>
          <Segmented
            label="Appearance"
            value={scheme}
            onChange={setScheme}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "both", label: "Both" },
            ]}
          />
        </div>
      </div>
      <div className="text-xs text-muted">Desktop 1440 pt @1x · iPad Pro 11 @2x · iPhone 15 Pro 393 pt @3x</div>
      <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
        <input type="checkbox" checked={uiElements} onChange={(e) => setUiElements(e.target.checked)} className="mt-0.5 h-4 w-4 accent-black" aria-describedby="add-ui-elements-hint" />
        <span>
          Also cut out UI elements
          <span id="add-ui-elements-hint" className="block text-xs text-muted">
            Buttons, cards, inputs and other components, each saved on its own. Page sections are always saved.
          </span>
        </span>
      </label>
      {list.length > 1 && (
        <FlowFields
          on={asFlow}
          setOn={setAsFlow}
          name={flowName}
          setName={setFlowName}
          type={flowType}
          setType={setFlowType}
          hint="Keep these pages in order as one journey (e.g. pricing → signup → onboarding)."
        />
      )}
      <div className="flex justify-end">
        {error && list.length > 0 && (
          <p role="alert" className="mr-auto self-center text-[13px] text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          Capture {list.length > 0 ? list.length : ""} page{list.length === 1 ? "" : "s"}
        </Button>
      </div>
    </form>
  );
}

const PLATFORM_OPTIONS = [
  { value: "ios", label: "iOS" },
  { value: "android", label: "Android" },
  { value: "web", label: "Web" },
  { value: "unknown", label: "Art & other" },
];

function ImageForm({ onDone }: { onDone: () => void }) {
  const [urls, setUrls] = useState("");
  const [allImages, setAllImages] = useState(false);
  const [fidelity, setFidelity] = useState("inspiration");
  const [platform, setPlatform] = useState("ios");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = parseUrls(urls);
  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!list.length) {
          setError("Add at least one image or page URL.");
          document.getElementById("add-image-urls")?.focus();
          return;
        }
        setError("");
        setBusy(true);
        try {
          await api("/api/captures", { method: "POST", body: JSON.stringify({ kind: "image", urls: list, allImages, fidelity, platform }) });
          toast(`Importing ${list.length} URL${list.length === 1 ? "" : "s"} — see Activity`);
          window.dispatchEvent(new Event("jobs-changed"));
          onDone();
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <label htmlFor="add-image-urls" className={labelCls}>
          Image or page URLs — one per line
        </label>
        <textarea
          id="add-image-urls"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "add-image-urls-error add-image-urls-hint" : "add-image-urls-hint"}
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          className={cx(field, "h-32 resize-none py-3 font-mono text-[13px]")}
          placeholder={"https://dribbble.com/shots/…\nhttps://www.pinterest.com/pin/…\nhttps://cdn.example.com/screen.png"}
        />
        {error && (
          <p id="add-image-urls-error" className="mt-1.5 text-[13px] text-red-700">
            {error}
          </p>
        )}
        <p id="add-image-urls-hint" className="mt-1.5 text-xs text-muted">
          Pinterest, Dribbble and Behance images are upgraded to the largest size. Video shots and animated GIFs are saved as videos under UI Interactions. For pages behind a login, run{" "}
          <code className="glass-well rounded px-1">pnpm cli login &lt;site&gt;</code> once.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-6">
        <div>
          <div className={labelCls} aria-hidden>
            Platform
          </div>
          <Segmented label="Platform" value={platform} onChange={setPlatform} options={PLATFORM_OPTIONS} />
        </div>
        <div>
          <div className={labelCls} aria-hidden>
            Fidelity
          </div>
          <Segmented
            label="Fidelity"
            value={fidelity}
            onChange={setFidelity}
            options={[
              { value: "inspiration", label: "Inspiration" },
              { value: "real-device", label: "Real screenshot" },
            ]}
          />
        </div>
      </div>
      <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
        <input type="checkbox" checked={allImages} onChange={(e) => setAllImages(e.target.checked)} className="h-4 w-4 accent-black" />
        Import every large image on each page (e.g. a whole Dribbble shot or Behance project)
      </label>
      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          Import {list.length > 0 ? list.length : ""} URL{list.length === 1 ? "" : "s"}
        </Button>
      </div>
    </form>
  );
}

function UploadForm({ onDone, defaultApp }: { onDone: () => void; defaultApp?: App | null }) {
  const tax = useTaxonomy();
  const { data: apps } = useApi<{ apps: App[] }>("/api/apps?limit=200&sort=name");
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState(defaultApp?.name ?? "");
  const [platform, setPlatform] = useState(defaultApp?.platform && defaultApp.platform !== "unknown" ? defaultApp.platform : "ios");
  const [category, setCategory] = useState(defaultApp?.category ?? "");
  const [fidelity, setFidelity] = useState("real-device");
  const [asFlow, setAsFlow] = useState(false);
  const [flowName, setFlowName] = useState("");
  const [flowType, setFlowType] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const [videoType, setVideoType] = useState("ui-interaction");
  const [progress, setProgress] = useState("");
  const existing = apps?.apps.find((a) => a.name.toLowerCase() === name.trim().toLowerCase() && a.platform === platform);

  const add = (list: FileList | File[]) =>
    setFiles((p) => [
      ...p,
      ...Array.from(list).filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/") || /\.(png|jpe?g|webp|gif|heic|avif|mp4|mov|webm|m4v)$/i.test(f.name)),
    ]);
  const videoCount = files.filter(isVideoFile).length;
  const motionCount = files.filter((f) => isVideoFile(f) || isGifFile(f)).length;
  const noun = (n: number) => (videoCount === n ? (n === 1 ? "video" : "videos") : videoCount ? "files" : n === 1 ? "image" : "images");

  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const problem = !files.length ? "Choose or drop at least one file." : asFlow && !flowName.trim() ? "Name the flow, or turn off Save as a flow." : "";
        setError(problem);
        if (problem) return;
        setBusy(true);
        try {
          const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          const flow = asFlow && flowName.trim();
          await uploadFiles(
            sorted,
            {
              fidelity,
              platform,
              name: name.trim() || undefined,
              category: category || undefined,
              flowName: flow ? flowName.trim() : undefined,
              flowType: flow && flowType ? flowType : undefined,
              videoType: motionCount ? videoType : undefined,
            },
            (sent, total) => setProgress(total > 8 * 1024 * 1024 ? `${Math.round((sent / total) * 100)}%` : ""),
          );
          toast(`Uploaded ${files.length} ${noun(files.length)}. Processing shows in Activity`);
          window.dispatchEvent(new Event("jobs-changed"));
          onDone();
        } catch (err) {
          setError(`Upload failed: ${(err as Error).message.slice(0, 160)}`);
        } finally {
          setBusy(false);
          setProgress("");
        }
      }}
    >
      <label
        data-dropzone
        onDragOver={(e) => (e.preventDefault(), setDrag(true))}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          add(e.dataTransfer.files);
        }}
        className={cx(
          "flex h-36 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
          drag ? "border-ink bg-surface" : "border-line-2 hover:bg-hover",
        )}
      >
        <input
          type="file"
          multiple
          aria-label="Choose screenshots, illustrations, GIFs or videos"
          accept="image/*,video/mp4,video/quicktime,video/webm"
          className="sr-only"
          onChange={(e) => e.target.files && add(e.target.files)} />
        <ImageIcon className="text-muted" />
        <div aria-live="polite" className="text-[14px] font-medium">{files.length ? `${files.length} ${noun(files.length)} selected` : "Drop screenshots, illustrations, GIFs or videos"}</div>
        <div className="text-xs text-muted">PNG, JPG, WebP, GIF, MP4, MOV, WebM (videos up to 400 MB). Device screenshots keep exact sizes (@2x/@3x detected)</div>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="add-app-name" className={labelCls}>
            App name
          </label>
          <input
            id="add-app-name"
            aria-describedby="add-app-name-hint"
            list="app-names"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Revolut"
            className={cx(field, "h-10")}
          />
          <datalist id="app-names">
            {apps?.apps.map((a) => (
              <option key={a.id} value={a.name} />
            ))}
          </datalist>
          <div id="add-app-name-hint" className="mt-1 text-xs text-muted">{existing ? "Adds a new version to this app" : name.trim() ? "Creates a new app" : ""}</div>
        </div>
        <div>
          <label htmlFor="add-category" className={labelCls}>
            Category
          </label>
          <select id="add-category" value={category} onChange={(e) => setCategory(e.target.value)} className={cx(field, "h-10")}>
            <option value="">{existing?.category ?? "Auto (Claude) / none"}</option>
            {tax?.categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-6">
        <div>
          <div className={labelCls} aria-hidden>
            Platform
          </div>
          <Segmented label="Platform" value={platform} onChange={setPlatform} options={PLATFORM_OPTIONS} />
        </div>
        <div>
          <div className={labelCls} aria-hidden>
            Fidelity
          </div>
          <Segmented
            label="Fidelity"
            value={fidelity}
            onChange={setFidelity}
            options={[
              { value: "real-device", label: "Device screenshot" },
              { value: "design-file", label: "Design file" },
              { value: "inspiration", label: "Inspiration" },
            ]}
          />
        </div>
      </div>
      {motionCount > 0 && (
        <div>
          <div className={labelCls} aria-hidden>
            {motionCount === 1 ? "This video or GIF is" : "These videos and GIFs are"}
          </div>
          <Segmented
            label="Videos and GIFs are"
            value={videoType}
            onChange={setVideoType}
            options={[
              { value: "ui-interaction", label: "UI interactions" },
              { value: "upload", label: "Other clips" },
            ]}
          />
          <p className="mt-1 text-xs text-muted">UI interactions are listed under UI Interactions; every video is also under Videos.</p>
        </div>
      )}
      {files.length > 1 && (
        <FlowFields
          on={asFlow}
          setOn={setAsFlow}
          name={flowName}
          setName={setFlowName}
          type={flowType}
          setType={setFlowType}
          hint="Screens are ordered by file name (1.png, 2.png …)."
        />
      )}
      <div className="flex justify-end">
        {error && (
          <p role="alert" className="mr-auto self-center text-[13px] text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          {busy ? `Uploading${progress ? ` ${progress}` : "…"}` : `Upload ${files.length > 0 ? `${files.length} ${noun(files.length)}` : ""}`}
        </Button>
      </div>
    </form>
  );
}
