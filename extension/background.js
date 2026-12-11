import { captureWebsite, fetchImage, getSettings, uploadImage } from "./lib.js";

/* ------------------------------------------------------------------ menus */

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "save-image", title: "Save image to Design Library", contexts: ["image"] });
    // Many sites lay a transparent layer over their images, so the browser sees no image there.
    chrome.contextMenus.create({ id: "save-under-cursor", title: "Save the image under the cursor", contexts: ["page", "link", "frame"] });
    chrome.contextMenus.create({ id: "save-screenshot", title: "Save a screenshot of what's visible", contexts: ["page", "image", "link"] });
    chrome.contextMenus.create({ id: "capture-page", title: "Capture this whole page (desktop + phone)", contexts: ["page"] });
  });
  if (details.reason === "install") {
    const { token } = await getSettings();
    if (!token) chrome.runtime.openOptionsPage();
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  const pageUrl = info.pageUrl || tab.url;
  if (info.menuItemId === "save-image" && info.srcUrl) {
    let src = info.srcUrl;
    if (src.startsWith("blob:")) src = await tabMessage(tab.id, { type: "blob-to-data", url: src }).catch(() => src);
    return save(tab.id, { srcUrl: src, pageUrl, title: tab.title });
  }
  if (info.menuItemId === "save-under-cursor") {
    const found = await tabMessage(tab.id, { type: "image-under-cursor" }).catch(() => null);
    if (!found?.src) return notify(tab.id, "error", "No image found under the cursor. Try the toolbar button to pick one.");
    return save(tab.id, { srcUrl: found.src, pageUrl, title: found.alt || tab.title });
  }
  if (info.menuItemId === "save-screenshot") return saveScreenshot(tab);
  if (info.menuItemId === "capture-page") return capturePage(tab);
});

/* ------------------------------------------------------------------ messages from the content script and popup */

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabId = msg.tabId ?? sender.tab?.id;
  if (msg.type === "save-image") {
    save(tabId, { srcUrl: msg.src, pageUrl: msg.pageUrl, title: msg.title }).then(reply);
    return true;
  }
  if (msg.type === "save-screenshot") {
    chrome.tabs.get(tabId).then(saveScreenshot).then(reply);
    return true;
  }
  if (msg.type === "capture-page") {
    chrome.tabs.get(tabId).then(capturePage).then(reply);
    return true;
  }
});

/* ------------------------------------------------------------------ actions */

async function save(tabId, { srcUrl, pageUrl, title }) {
  notify(tabId, "busy", "Saving…");
  try {
    const blob = await fetchImage(srcUrl);
    await uploadImage(blob, { srcUrl, pageUrl, title });
    notify(tabId, "ok", "Saved to your library");
    return { ok: true };
  } catch (e) {
    notify(tabId, "error", e.message || "Couldn't save that image.");
    return { ok: false, error: e.message };
  }
}

async function saveScreenshot(tab) {
  notify(tab.id, "busy", "Saving screenshot…");
  try {
    // Hide our own Save button so it isn't in the picture.
    await tabMessage(tab.id, { type: "hide-ui" }).catch(() => {});
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const blob = await (await fetch(dataUrl)).blob();
    await uploadImage(blob, { srcUrl: "", pageUrl: tab.url, title: tab.title });
    notify(tab.id, "ok", "Screenshot saved to your library");
    return { ok: true };
  } catch (e) {
    notify(tab.id, "error", e.message || "Couldn't take the screenshot.");
    return { ok: false, error: e.message };
  }
}

async function capturePage(tab) {
  if (!/^https?:/.test(tab.url || "")) return notify(tab.id, "error", "Only web pages can be captured.");
  try {
    await captureWebsite(tab.url);
    notify(tab.id, "ok", "Capturing this page. It shows up in Activity, then in your library.");
    return { ok: true };
  } catch (e) {
    notify(tab.id, "error", e.message);
    return { ok: false, error: e.message };
  }
}

/* ------------------------------------------------------------------ feedback */

function tabMessage(tabId, msg) {
  return chrome.tabs.sendMessage(tabId, msg);
}

const BADGE = { ok: ["✓", "#15803d"], error: ["!", "#b91c1c"], busy: ["…", "#4b5563"] };

/** A toast on the page when the content script is there, and the toolbar badge either way. */
function notify(tabId, kind, text) {
  if (tabId == null) return;
  const [badge, color] = BADGE[kind];
  chrome.action.setBadgeText({ tabId, text: badge }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
  if (kind !== "busy") setTimeout(() => chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {}), 4000);
  tabMessage(tabId, { type: "toast", kind, text }).catch(() => {});
}
