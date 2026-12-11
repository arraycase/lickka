import { DEFAULT_SERVER, api, getSettings } from "./lib.js";

const $ = (id) => document.getElementById(id);
const s = await getSettings();
$("server").value = s.server;
$("token").value = s.token;
$("hover").checked = s.hoverButton;

$("tokens-link").addEventListener("click", (e) => {
  e.preventDefault();
  const server = $("server").value.trim() || DEFAULT_SERVER;
  chrome.tabs.create({ url: server.replace(/\/+$/, "") + "/connect" });
});

$("hover").addEventListener("change", () => chrome.storage.local.set({ hoverButton: $("hover").checked }));

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = $("status");
  const field = (id, ok) => $(id).setAttribute("aria-invalid", String(!ok));
  let server = $("server").value.trim() || DEFAULT_SERVER;
  const token = $("token").value.trim();
  let validUrl = true;
  try {
    const u = new URL(server);
    validUrl = u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1";
    server = u.origin;
  } catch {
    validUrl = false;
  }
  field("server", validUrl);
  field("token", !!token);
  if (!validUrl) {
    status.textContent = "Enter the library's https:// address.";
    status.dataset.kind = "error";
    return $("server").focus();
  }
  if (!token) {
    status.textContent = "Enter the access token.";
    status.dataset.kind = "error";
    return $("token").focus();
  }
  // Ask for access to the library's site only if it isn't covered already.
  await chrome.permissions.request({ origins: [server + "/*"] }).catch(() => {});
  await chrome.storage.local.set({ server, token });
  $("server").value = server;
  status.textContent = "Testing…";
  status.dataset.kind = "";
  try {
    const stats = await api("/api/stats");
    status.textContent = `Connected. Your library has ${stats.sources ?? 0} sites and apps.`;
    status.dataset.kind = "ok";
  } catch (err) {
    status.textContent = err.message;
    status.dataset.kind = "error";
  }
});
