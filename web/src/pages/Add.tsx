import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api";
import { Button, cx } from "../components/ui";

type Tab = "website" | "image" | "upload";

export default function AddPage() {
  const [tab, setTab] = useState<Tab>("website");
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Add references</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Only the URLs you paste here are captured. Captures run in the background — follow them on the Jobs page.
        </p>
      </div>
      <div className="flex rounded-xl border border-zinc-200 bg-white p-1">
        {(
          [
            ["website", "Website pages", "Full-page screenshots + sections, components & tokens"],
            ["image", "Image URLs", "Dribbble shots, Pinterest pins, Behance, any image page"],
            ["upload", "Upload files", "Screenshots and design exports from your computer"],
          ] as const
        ).map(([value, label, hint]) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={cx("flex-1 rounded-lg px-4 py-2.5 text-left transition", tab === value ? "bg-zinc-900 text-white" : "hover:bg-zinc-100")}
          >
            <div className="text-sm font-medium">{label}</div>
            <div className={cx("text-xs", tab === value ? "text-zinc-300" : "text-zinc-500")}>{hint}</div>
          </button>
        ))}
      </div>
      {tab === "website" && <WebsiteForm />}
      {tab === "image" && <ImageForm />}
      {tab === "upload" && <UploadForm />}
    </div>
  );
}

const card = "space-y-5 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm";
const label = "text-sm font-medium";
const textarea = "h-40 w-full rounded-lg border border-zinc-200 px-3 py-2 font-mono text-sm outline-none focus:border-zinc-400";

const parseUrls = (s: string) =>
  s
    .split(/\s+/)
    .map((u) => u.trim())
    .filter((u) => u && !u.startsWith("#"));

function WebsiteForm() {
  const navigate = useNavigate();
  const [urls, setUrls] = useState("");
  const [viewports, setViewports] = useState<string[]>(["desktop", "mobile"]);
  const [scheme, setScheme] = useState("light");
  const [busy, setBusy] = useState(false);
  const list = parseUrls(urls);
  return (
    <form
      className={card}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await api("/api/captures", { method: "POST", body: JSON.stringify({ kind: "website", urls: list, viewports, colorScheme: scheme }) });
        navigate("/jobs");
      }}
    >
      <div className="space-y-2">
        <div className={label}>Page URLs (one per line)</div>
        <textarea value={urls} onChange={(e) => setUrls(e.target.value)} className={textarea} placeholder={"https://linear.app\nhttps://stripe.com/pricing"} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <div className={label}>Viewports</div>
          <div className="flex gap-2">
            {["desktop", "tablet", "mobile"].map((v) => (
              <label key={v} className="flex items-center gap-1.5 text-sm capitalize">
                <input
                  type="checkbox"
                  checked={viewports.includes(v)}
                  onChange={(e) => setViewports((p) => (e.target.checked ? [...p, v] : p.filter((x) => x !== v)))}
                />
                {v}
              </label>
            ))}
          </div>
          <div className="text-xs text-zinc-500">Desktop 1440px · Tablet iPad Pro 11 @2x · Mobile iPhone 15 Pro @3x</div>
        </div>
        <div className="space-y-2">
          <div className={label}>Colour scheme</div>
          <div className="flex gap-3">
            {["light", "dark", "both"].map((s) => (
              <label key={s} className="flex items-center gap-1.5 text-sm capitalize">
                <input type="radio" name="scheme" checked={scheme === s} onChange={() => setScheme(s)} />
                {s}
              </label>
            ))}
          </div>
        </div>
      </div>
      <Button variant="primary" disabled={!list.length || !viewports.length || busy}>
        Capture {list.length || ""} page{list.length === 1 ? "" : "s"}
      </Button>
    </form>
  );
}

function ImageForm() {
  const navigate = useNavigate();
  const [urls, setUrls] = useState("");
  const [allImages, setAllImages] = useState(false);
  const [fidelity, setFidelity] = useState("inspiration");
  const [platform, setPlatform] = useState("unknown");
  const [busy, setBusy] = useState(false);
  const list = parseUrls(urls);
  return (
    <form
      className={card}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await api("/api/captures", {
          method: "POST",
          body: JSON.stringify({ kind: "image", urls: list, allImages, fidelity, platform }),
        });
        navigate("/jobs");
      }}
    >
      <div className="space-y-2">
        <div className={label}>Image or page URLs (one per line)</div>
        <textarea
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          className={textarea}
          placeholder={"https://dribbble.com/shots/…\nhttps://www.pinterest.com/pin/…\nhttps://cdn.example.com/screen.png"}
        />
        <div className="text-xs text-zinc-500">
          Known CDNs (Pinterest, Dribbble, Behance) are upgraded to the largest available size. For logged-in pages run{" "}
          <code className="rounded bg-zinc-100 px-1">pnpm cli login https://www.pinterest.com</code> once on the capture machine.
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <label className="space-y-2">
          <div className={label}>Fidelity</div>
          <select value={fidelity} onChange={(e) => setFidelity(e.target.value)} className="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-sm">
            <option value="inspiration">inspiration (mood)</option>
            <option value="real-device">real-device (exact screenshot)</option>
            <option value="design-file">design-file</option>
          </select>
        </label>
        <label className="space-y-2">
          <div className={label}>Platform</div>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-sm">
            {["unknown", "ios", "android", "web"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="flex items-end gap-2 pb-1.5 text-sm">
          <input type="checkbox" checked={allImages} onChange={(e) => setAllImages(e.target.checked)} />
          Import every large image on the page
        </label>
      </div>
      <Button variant="primary" disabled={!list.length || busy}>
        Import {list.length || ""} URL{list.length === 1 ? "" : "s"}
      </Button>
    </form>
  );
}

function UploadForm() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<File[]>([]);
  const [fidelity, setFidelity] = useState("real-device");
  const [platform, setPlatform] = useState("ios");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  return (
    <form
      className={card}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const fd = new FormData();
        files.forEach((f) => fd.append("files", f));
        fd.set("fidelity", fidelity);
        fd.set("platform", platform);
        if (name) fd.set("name", name);
        await api("/api/uploads", { method: "POST", body: fd });
        navigate("/jobs");
      }}
    >
      <label
        onDragOver={(e) => (e.preventDefault(), setDrag(true))}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          setFiles((p) => [...p, ...Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"))]);
        }}
        className={cx(
          "flex h-40 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed text-sm transition",
          drag ? "border-indigo-400 bg-indigo-50" : "border-zinc-300 hover:bg-zinc-50",
        )}
      >
        <input
          type="file"
          multiple
          accept="image/*"
          className="hidden"
          onChange={(e) => setFiles((p) => [...p, ...Array.from(e.target.files ?? [])])}
        />
        <div className="font-medium">Drop images here or click to choose</div>
        <div className="text-zinc-500">{files.length ? `${files.length} file(s) selected` : "PNG, JPG, WebP…"}</div>
      </label>
      <div className="grid gap-5 sm:grid-cols-3">
        <label className="space-y-2">
          <div className={label}>Name (optional)</div>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Revolut onboarding" className="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-sm" />
        </label>
        <label className="space-y-2">
          <div className={label}>Fidelity</div>
          <select value={fidelity} onChange={(e) => setFidelity(e.target.value)} className="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-sm">
            <option value="real-device">real-device (exact screenshot)</option>
            <option value="design-file">design-file (export)</option>
            <option value="inspiration">inspiration</option>
          </select>
        </label>
        <label className="space-y-2">
          <div className={label}>Platform</div>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-sm">
            {["ios", "android", "web", "unknown"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      <Button variant="primary" disabled={!files.length || busy}>
        Upload {files.length || ""} file{files.length === 1 ? "" : "s"}
      </Button>
    </form>
  );
}
