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
  if (res.status === 413) throw new Error("That image is too large to upload.");
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `The library answered ${res.status}.`);
  }
  return res.json();
}

/* ------------------------------------------------------------------ images */

// Netlify functions accept request bodies up to 6 MB; stay well under it.
const MAX_BYTES = 4.5 * 1024 * 1024;
const MAX_SIDE = 4096;
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp", "image/tiff": "tiff", "image/heic": "heic" };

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

/** Fetch an image (trying larger versions first) and return a Blob the server accepts. */
export async function fetchImage(url) {
  let lastError = "Couldn't download the image.";
  for (const candidate of [...new Set(upgradeUrl(url))]) {
    try {
      const res = await fetch(candidate, { credentials: "include" });
      if (!res.ok) {
        lastError = `The site answered ${res.status} for that image.`;
        continue;
      }
      const blob = await res.blob();
      if (!blob.type.startsWith("image/") && !/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(candidate)) {
        lastError = "That link isn't an image.";
        continue;
      }
      return await fitForUpload(blob);
    } catch (e) {
      lastError = e?.message || lastError;
    }
  }
  throw new Error(lastError);
}

/** SVGs are rasterised, and very large images are resized so the upload goes through. */
async function fitForUpload(blob) {
  const type = blob.type || "image/png";
  if (type === "image/svg+xml") throw new Error("SVG images can't be saved yet. Take a screenshot instead.");
  if (blob.size <= MAX_BYTES && EXT[type]) return blob;
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.92, 0.85, 0.75, 0.6]) {
    const out = await canvas.convertToBlob({ type: "image/webp", quality });
    if (out.size <= MAX_BYTES) return out;
  }
  throw new Error("That image is too large to upload.");
}

export function fileFor(blob, url) {
  const ext = EXT[blob.type] || "png";
  let base = "image";
  try {
    base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "image").replace(/\.[a-z0-9]+$/i, "") || "image";
  } catch {
    /* data: or blob: URL */
  }
  return new File([blob], `${base.slice(0, 80)}.${ext}`, { type: blob.type || "image/png" });
}

/** Upload one image. Saves are grouped by site, so everything from dribbble.com sits together. */
export async function uploadImage(blob, { srcUrl, pageUrl, title }) {
  let site = "Saved from the web";
  try {
    site = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    /* keep default */
  }
  const fd = new FormData();
  fd.append("files", fileFor(blob, srcUrl || pageUrl || ""));
  fd.append("fidelity", "inspiration");
  fd.append("platform", "unknown");
  fd.append("name", site);
  if (pageUrl) fd.append("pageUrl", pageUrl);
  if (title) fd.append("title", title);
  return api("/api/uploads", { method: "POST", body: fd });
}

/** Queue a full-page capture of a website (desktop and phone), like Add → Website in the app. */
export function captureWebsite(url) {
  return api("/api/captures", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "website", urls: [url], viewports: ["desktop", "mobile"], colorScheme: "light" }),
  });
}
