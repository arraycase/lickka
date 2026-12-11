import { getSettings } from "./lib.js";

const $ = (id) => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const settings = await getSettings();

$("open-library").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: settings.server });
});

if (!settings.token) {
  $("setup").hidden = false;
  $("main").hidden = true;
} else {
  setup();
}

function setup() {
  const web = /^https?:/.test(tab?.url || "");
  $("screenshot").addEventListener("click", () => run($("screenshot"), "save-screenshot", "Saved"));
  $("capture").disabled = !web;
  $("capture").addEventListener("click", () => run($("capture"), "capture-page", "Capturing"));
  if (!web) {
    $("images-status").textContent = "Open a web page to save its images.";
    return;
  }
  listImages();
}

async function run(btn, type, done) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Working…";
  const r = await chrome.runtime.sendMessage({ type, tabId: tab.id });
  btn.textContent = r?.ok ? done : "Failed";
  if (!r?.ok) $("images-status").textContent = r?.error || "Something went wrong.";
  setTimeout(() => ((btn.textContent = label), (btn.disabled = false)), 2000);
}

/* ------------------------------------------------------------------ the page's images, like Pinterest's picker */

async function listImages() {
  let found = [];
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectImages });
    found = res?.result ?? [];
  } catch {
    $("images-status").textContent = "This page doesn't allow extensions to read it.";
    return;
  }
  $("images-status").textContent = found.length
    ? `${found.length} image${found.length === 1 ? "" : "s"}. Choose one to save it.`
    : "No large images here. Try a screenshot instead.";
  const list = $("images");
  for (const img of found) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pick";
    const name = img.alt || img.src.split("/").pop()?.split("?")[0] || "image";
    b.setAttribute("aria-label", `Save ${name.slice(0, 80)}, ${img.w} by ${img.h}`);
    const thumb = document.createElement("img");
    thumb.src = img.src;
    thumb.alt = "";
    thumb.loading = "lazy";
    const size = document.createElement("span");
    size.className = "size";
    size.setAttribute("aria-hidden", "true");
    size.textContent = `${img.w}×${img.h}`;
    b.append(thumb, size);
    b.addEventListener("click", () => saveOne(b, img));
    li.append(b);
    list.append(li);
  }
}

async function saveOne(b, img) {
  if (b.dataset.state === "saving" || b.dataset.state === "saved") return;
  b.dataset.state = "saving";
  $("images-status").textContent = "Saving…";
  // The background worker does the upload, so it finishes even if this popup closes.
  const r = await chrome.runtime.sendMessage({ type: "save-image", tabId: tab.id, src: img.src, pageUrl: tab.url, title: img.alt || tab.title });
  try {
    if (!r?.ok) throw new Error(r?.error);
    b.dataset.state = "saved";
    b.setAttribute("aria-label", `${b.getAttribute("aria-label")}, saved`);
    $("images-status").textContent = "Saved to your library.";
  } catch (e) {
    delete b.dataset.state;
    $("images-status").textContent = e.message || "Couldn't save that image.";
  }
}

/** Runs inside the page: every image at least 150px, largest first, without duplicates. */
function collectImages() {
  const MIN = 150;
  const seen = new Map();
  const add = (src, w, h, alt) => {
    if (!src || src.startsWith("data:image/svg") || /\.svg(\?|$)/i.test(src)) return;
    const abs = new URL(src, location.href).href;
    if (abs.startsWith("blob:")) return;
    const prev = seen.get(abs);
    if (!prev || prev.w * prev.h < w * h) seen.set(abs, { src: abs, w: Math.round(w), h: Math.round(h), alt: (alt || "").trim() });
  };
  const best = (img) => {
    let out = img.currentSrc || img.src;
    let bw = 0;
    for (const part of (img.srcset || "").split(",")) {
      const [u, s] = part.trim().split(/\s+/);
      const w = parseFloat(s) || 0;
      if (u && /w$/.test(s || "") && w > bw) (out = u), (bw = w);
    }
    return out;
  };
  for (const img of document.images) {
    const w = Math.max(img.naturalWidth, img.width);
    const h = Math.max(img.naturalHeight, img.height);
    if (w >= MIN && h >= MIN) add(best(img), w, h, img.alt);
  }
  for (const el of document.querySelectorAll("[style*='background']")) {
    const m = getComputedStyle(el).backgroundImage.match(/url\(["']?(.*?)["']?\)/);
    const r = el.getBoundingClientRect();
    if (m && r.width >= MIN && r.height >= MIN) add(m[1], r.width, r.height, el.getAttribute("aria-label"));
  }
  for (const v of document.querySelectorAll("video[poster]")) add(v.poster, v.videoWidth || v.clientWidth, v.videoHeight || v.clientHeight, "");
  const og = document.querySelector("meta[property='og:image']")?.getAttribute("content");
  if (og) add(og, 1200, 630, "Page preview image");
  return [...seen.values()].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 60);
}
