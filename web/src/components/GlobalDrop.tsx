import { useEffect, useRef, useState } from "react";
import { uploadFiles } from "../api";
import { ImageIcon } from "./icons";
import { toast } from "./ui";

const MEDIA = /\.(png|jpe?g|webp|gif|heic|avif|mp4|mov|webm|m4v)$/i;
const isMedia = (f: File) => f.type.startsWith("image/") || f.type.startsWith("video/") || MEDIA.test(f.name);
const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(f.name);

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
/** Drop targets of their own (the Add dialog's upload box) handle the files themselves. */
const overOwnDropzone = (e: DragEvent) => e.target instanceof Element && !!e.target.closest("[data-dropzone]");

/**
 * Drop images or videos anywhere in the app to add them. They go through the normal upload
 * pipeline, which classifies design type and style (CLIP, free) and tags them with Claude when
 * an API key is set. Platform is left "unknown" so tagging can fill it in.
 */
export function GlobalDrop() {
  const [active, setActive] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    const reset = () => {
      depth.current = 0;
      setActive(false);
    };
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current++;
      setActive(!overOwnDropzone(e));
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // allow dropping (otherwise the browser opens the file)
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      setActive(!overOwnDropzone(e));
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setActive(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      reset();
      if (overOwnDropzone(e)) return;
      void upload(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragend", reset);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragend", reset);
    };
  }, []);

  if (!active) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center bg-white/70 p-6 backdrop-blur-sm">
      <div className="flex h-full max-h-[420px] w-full max-w-[640px] flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-ink bg-white/90 text-center shadow-xl">
        <ImageIcon className="text-ink" />
        <div className="text-[18px] font-semibold tracking-tight">Drop to add to your library</div>
        <div className="max-w-sm text-[13px] text-muted">
          Images, GIFs and videos are uploaded and tagged automatically. Videos and animated GIFs go to UI Interactions.
        </div>
      </div>
    </div>
  );
}

async function upload(dropped: File[]) {
  const files = dropped.filter(isMedia);
  const skipped = dropped.length - files.length;
  if (!files.length) {
    toast(skipped ? "Only images and videos can be added" : "Nothing to add");
    return;
  }
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const videos = files.filter(isVideo).length;
  const noun = videos === files.length ? (files.length === 1 ? "video" : "videos") : videos ? "files" : files.length === 1 ? "image" : "images";
  toast(`Uploading ${files.length} ${noun}…`);
  try {
    let shown = 0;
    await uploadFiles(
      files,
      {
        fidelity: "inspiration",
        platform: "unknown",
        name: `Dropped ${new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`,
        // Dropped videos and GIFs are filed as UI interactions; change it on the item if not.
        videoType: "ui-interaction",
      },
      (sent, total) => {
        const pct = Math.floor((sent / total) * 10) * 10;
        if (total > 8 * 1024 * 1024 && pct > shown && pct < 100) toast(`Uploading ${files.length} ${noun}… ${(shown = pct)}%`);
      },
    );
    toast(`Added ${files.length} ${noun} — tagging in the background${skipped ? ` (${skipped} skipped)` : ""}`);
    window.dispatchEvent(new Event("jobs-changed"));
  } catch (err) {
    toast(`Upload failed: ${(err as Error).message.slice(0, 120)}`);
  }
}
