// Shared by the background worker, popup and options page.

export const DEFAULT_SERVER = "https://lickka.netlify.app";

export async function getSettings() {
  const s = await chrome.storage.local.get({ server: DEFAULT_SERVER, token: "", hoverButton: true });
  return { ...s, server: String(s.server || DEFAULT_SERVER).replace(/\/+$/, "") };
}

/** Calls the library API with the saved token. Throws an Error with a readable message. */
export async function api(path, init = {}) {
  const { server, token } = await getSettings();
  if (!token) throw new Error("Add your access token in the extension settings first.");
  let res;
  try {
    res = await fetch(server + path, { ...init, headers: { ...(init.headers || {}), authorization: `Bearer ${token}` } });
  } catch {
    throw new Error(`Can't reach ${new URL(server).host}. Check the server address in settings.`);
  }
  if (res.status === 401 || res.status === 403) throw new Error("The access token was refused. Check it in the extension settings.");
  if (res.status === 413) throw new Error("That file is too large to upload.");
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `The library answered ${res.status}.`);
  }
  return res.json();
}

/* ------------------------------------------------------------------ images, GIFs and videos */

// Netlify functions accept request bodies up to 6 MB, so larger files go up in 4 MB parts.
const PART_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_VIDEO_BYTES = 400 * 1024 * 1024;
const MAX_SIDE = 4096;
const EXT = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp", "image/tiff": "tiff", "image/heic": "heic",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-m4v": "m4v",
};
const VIDEO_URL = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;
const IMAGE_URL = /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i;

export const isVideoBlob = (blob) => (blob.type || "").startsWith("video/");

/** Ask for the biggest version of an image the host serves (Pinterest, Dribbble, Behance, Unsplash). */
export function upgradeUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname === "i.pinimg.com") return [url.replace(/\/\d+x(\d+)?\//, "/originals/"), url.replace(/\/\d+x(\d+)?\//, "/736x/"), url];
    if (u.hostname.endsWith("dribbble.com") && u.search) return [url.split("?")[0], url];
    if (u.hostname.endsWith("behance.net")) return [url.replace(/\/project_modules\/[^/]+\//, "/project_modules/source/"), url.replace(/\/project_modules\/[^/]+\//, "/project_modules/fs/"), url];
    if (u.hostname === "images.unsplash.com") {
      u.searchParams.set("w", "2400");
      u.searchParams.delete("h");
      return [u.toString(), url];
    }
  } catch {
    /* not a URL */
  }
  return [url];
}

/**
 * Fetch an image, GIF or video and return a Blob the server accepts. Images try larger
 * versions first; videos and GIFs are kept as they are (so animations survive).
 */
export async function fetchMedia(url, { video = false } = {}) {
  let lastError = video ? "Couldn't download the video." : "Couldn't download the image.";
  const candidates = video || VIDEO_URL.test(url) ? [url] : [...new Set(upgradeUrl(url))];
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate, { credentials: "include" });
      if (!res.ok) {
        lastError = `The site answered ${res.status} for that ${video ? "video" : "image"}.`;
        continue;
      }
      let blob = await res.blob();
      // Some hosts send videos and images as application/octet-stream.
      if (!blob.type || blob.type === "application/octet-stream") {
        const ext = (candidate.match(VIDEO_URL) || candidate.match(IMAGE_URL))?.[1]?.toLowerCase();
        const type = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif" }[ext];
        if (type) blob = new Blob([blob], { type });
      }
      if (isVideoBlob(blob)) {
        if (blob.size > MAX_VIDEO_BYTES) throw new Error("That video is over 400 MB.");
        return blob;
      }
      if (!blob.type.startsWith("image/")) {
        lastError = video ? "That link isn't a video file." : "That link isn't an image.";
        continue;
      }
      return await fitForUpload(blob);
    } catch (e) {
      lastError = e?.message || lastError;
    }
  }
  throw new Error(lastError);
}
/** Kept for callers that only save images. */
export const fetchImage = (url) => fetchMedia(url);

/** SVGs are rasterised, unknown formats converted, and huge images resized. GIFs stay GIFs. */
async function fitForUpload(blob) {
  const type = blob.type || "image/png";
  if (type === "image/svg+xml") throw new Error("SVG images can't be saved yet. Take a screenshot instead.");
  if (blob.size <= MAX_IMAGE_BYTES && EXT[type]) return blob;
  if (type === "image/gif") throw new Error("That GIF is over 40 MB.");
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
}

export function fileFor(blob, url) {
  const ext = EXT[blob.type] || (isVideoBlob(blob) ? "mp4" : "png");
  let base = isVideoBlob(blob) ? "video" : "image";
  try {
    base = decodeURIComponent(new URL(url).pathname.split("/").pop() || base).replace(/\.[a-z0-9]+$/i, "") || base;
  } catch {
    /* data: or blob: URL */
  }
  return new File([blob], `${base.slice(0, 80)}.${ext}`, { type: blob.type || "image/png" });
}

const uploadId = () =>
  "up_" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);

/**
 * Upload one image, GIF or video. Saves are grouped by site, so everything from dribbble.com
 * sits together. Videos and animated GIFs are filed under UI Interactions.
 */
export async function uploadMedia(blob, { srcUrl, pageUrl, title, onProgress }) {
  let site = "Saved from the web";
  try {
    site = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    /* keep default */
  }
  const file = fileFor(blob, srcUrl || pageUrl || "");
  const fd = new FormData();
  if (file.size <= PART_BYTES) {
    fd.append("files", file);
  } else {
    const upload = uploadId();
    const parts = Math.ceil(file.size / PART_BYTES);
    for (let i = 0; i < parts; i++) {
      const body = file.slice(i * PART_BYTES, Math.min(file.size, (i + 1) * PART_BYTES));
      for (let attempt = 1; ; attempt++) {
        try {
          await api(`/api/uploads/parts/${upload}/${i}`, { method: "PUT", body, headers: { "content-type": "application/octet-stream" } });
          break;
        } catch (e) {
          if (attempt >= 3) throw e;
          await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
      }
      onProgress?.((i + 1) / parts);
    }
    fd.append("chunked", JSON.stringify([{ upload, name: file.name, type: file.type, size: file.size, parts }]));
  }
  fd.append("fidelity", "inspiration");
  fd.append("platform", "unknown");
  fd.append("name", site);
  fd.append("videoType", "ui-interaction");
  if (pageUrl) fd.append("pageUrl", pageUrl);
  if (title) fd.append("title", title);
  return api("/api/uploads", { method: "POST", body: fd });
}
/** Kept for callers that only save images. */
export const uploadImage = (blob, meta) => uploadMedia(blob, meta);

/** Queue a full-page capture of a website (desktop and phone), like Add → Website in the app. */
export function captureWebsite(url) {
  return api("/api/captures", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "website", urls: [url], viewports: ["desktop", "mobile"], colorScheme: "light" }),
  });
}
