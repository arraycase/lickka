// Runs on every page: the Save button on hover, the toast, and finding images for the menus.
(() => {
  if (window.__designLibrarySaver) return;
  window.__designLibrarySaver = true;

  const MIN = 150; // images smaller than this (icons, avatars) get no button
  // No Save button on the library itself: it marks its pages, and we also know its address.
  const isLibrary = (server) => {
    if (document.querySelector('meta[name="design-library-app"]')) return true;
    try {
      return new URL(server).origin === location.origin;
    } catch {
      return false;
    }
  };
  let enabled = false;
  const apply = (s) => (enabled = s.hoverButton && !isLibrary(s.server));
  chrome.storage.local.get({ hoverButton: true, server: "https://lickka.netlify.app" }, apply);
  chrome.storage.onChanged.addListener(() =>
    chrome.storage.local.get({ hoverButton: true, server: "https://lickka.netlify.app" }, apply),
  );

  /* ------------------------------------------------------------ UI in a shadow root, so page styles can't reach it */

  const host = document.createElement("design-library-saver");
  host.style.cssText = "all: initial; position: fixed; inset: 0 auto auto 0; z-index: 2147483647; pointer-events: none;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .save {
        position: fixed; display: none; align-items: center; gap: 6px; pointer-events: auto;
        height: 32px; padding: 0 14px 0 10px; border: 0; border-radius: 999px; cursor: pointer;
        font: 600 13px/1 system-ui, -apple-system, "Segoe UI", sans-serif; color: #0b0b0b; background: #fff;
        box-shadow: 0 0 0 1px rgba(0,0,0,.12), 0 2px 10px rgba(0,0,0,.22);
      }
      .save:hover { background: #f1f1f1; }
      .save:focus-visible { outline: 2px solid #fff; outline-offset: 2px; box-shadow: 0 0 0 4px #0b0b0b; }
      .save img { width: 18px; height: 18px; }
      .toast {
        position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); max-width: min(90vw, 420px);
        padding: 12px 18px; border-radius: 999px; background: rgba(20,20,20,.92); color: #fff;
        font: 500 13px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; display: none; pointer-events: auto;
      }
      .toast[data-kind="error"] { background: #991b1b; border-radius: 14px; }
      @media (prefers-reduced-motion: no-preference) {
        .toast { animation: rise .18s ease-out; }
        @keyframes rise { from { opacity: 0; transform: translate(-50%, 6px); } }
      }
    </style>
    <button class="save" type="button"><img alt="" src="${chrome.runtime.getURL("icons/32.png")}">Save</button>
    <div class="toast" role="status" aria-live="polite"></div>`;
  const button = root.querySelector(".save");
  const toast = root.querySelector(".toast");
  (document.body || document.documentElement).appendChild(host);

  /* ------------------------------------------------------------ finding images */

  /** The largest source an <img> offers (srcset), falling back to what is shown. */
  function bestSrc(img) {
    let best = img.currentSrc || img.src;
    let bestW = 0;
    for (const part of (img.srcset || "").split(",")) {
      const [url, size] = part.trim().split(/\s+/);
      const w = parseFloat(size) || 0;
      if (url && /w$/.test(size || "") && w > bestW) (best = new URL(url, location.href).href), (bestW = w);
    }
    return best;
  }

  function bgImage(el) {
    const m = getComputedStyle(el).backgroundImage.match(/url\(["']?(.*?)["']?\)/);
    return m ? new URL(m[1], location.href).href : null;
  }

  /** The image at a point, looking through transparent overlays sites put on top. */
  function imageAt(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === host) continue;
      const r = el.getBoundingClientRect();
      if (r.width < MIN || r.height < MIN) continue;
      if (el instanceof HTMLImageElement && (el.currentSrc || el.src)) return { el, src: bestSrc(el), alt: el.alt };
      if (el instanceof HTMLVideoElement && el.poster) return { el, src: el.poster, alt: "" };
      const bg = bgImage(el);
      if (bg && !bg.startsWith("data:image/svg")) return { el, src: bg, alt: el.getAttribute("aria-label") || "" };
    }
    return null;
  }

  /* ------------------------------------------------------------ hover button */

  let current = null;
  let hideTimer;
  let lastMove = 0;

  function place(target) {
    const r = target.el.getBoundingClientRect();
    button.style.left = `${Math.max(8, r.left + 10)}px`;
    button.style.top = `${Math.max(8, r.top + 10)}px`;
    button.style.display = "inline-flex";
    button.setAttribute("aria-label", target.alt ? `Save image: ${target.alt.slice(0, 80)}` : "Save image to Design Library");
  }
  function hide() {
    button.style.display = "none";
    current = null;
  }

  document.addEventListener(
    "mousemove",
    (e) => {
      if (!enabled) return;
      const now = performance.now();
      if (now - lastMove < 80) return;
      lastMove = now;
      if (e.composedPath().includes(host)) return clearTimeout(hideTimer);
      const found = imageAt(e.clientX, e.clientY);
      if (found) {
        clearTimeout(hideTimer);
        if (!current || current.el !== found.el) current = found;
        place(current);
      } else if (current) {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hide, 250);
      }
    },
    { passive: true },
  );
  addEventListener("scroll", hide, { passive: true, capture: true });
  addEventListener("keydown", (e) => e.key === "Escape" && hide());

  button.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!current) return;
    const { src, alt } = current;
    hide();
    chrome.runtime.sendMessage({ type: "save-image", src: await shareable(src), pageUrl: location.href, title: alt || document.title });
  });

  /** blob: URLs only exist in this page, so turn them into data URLs the extension can read. */
  async function shareable(src) {
    if (!src.startsWith("blob:")) return src;
    const blob = await (await fetch(src)).blob();
    return await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(blob);
    });
  }

  /* ------------------------------------------------------------ right-click memory */

  let lastContext = { x: 0, y: 0 };
  document.addEventListener("contextmenu", (e) => (lastContext = { x: e.clientX, y: e.clientY }), true);

  /* ------------------------------------------------------------ messages from the extension */

  let toastTimer;
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg.type === "toast") {
      toast.textContent = msg.text;
      toast.dataset.kind = msg.kind;
      toast.style.display = "block";
      clearTimeout(toastTimer);
      if (msg.kind !== "busy") toastTimer = setTimeout(() => (toast.style.display = "none"), msg.kind === "error" ? 8000 : 4000);
    } else if (msg.type === "image-under-cursor") {
      const found = imageAt(lastContext.x, lastContext.y);
      if (!found) return reply(null);
      shareable(found.src).then((src) => reply({ src, alt: found.alt }));
      return true;
    } else if (msg.type === "blob-to-data") {
      shareable(msg.url).then(reply);
      return true;
    } else if (msg.type === "hide-ui") {
      hide();
      toast.style.display = "none";
      requestAnimationFrame(() => requestAnimationFrame(() => reply(true)));
      return true;
    }
  });
})();
