/** Smoke test for the MCP endpoint: pnpm tsx scripts/mcp-smoke.ts [url] */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.argv[2] ?? "http://localhost:8787/mcp";
const headers: Record<string, string> = process.env.API_TOKEN ? { Authorization: `Bearer ${process.env.API_TOKEN}` } : {};
const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
const tools = await client.listTools();
console.log("tools:", tools.tools.map((t) => t.name).join(", "));
const text = (r: any) => r.content.find((c: any) => c.type === "text")?.text ?? "";
const search = await client.callTool({ name: "search_designs", arguments: { query: "pricing cards", kind: "section", limit: 3 } });
const parsed = JSON.parse(text(search));
console.log("search total:", parsed.total, "top:", parsed.results.map((r: any) => `${r.type}:${r.title}`));
const first = parsed.results[0];
const got = await client.callTool({ name: "get_design", arguments: { id: first.id } });
const detail = JSON.parse(text(got));
const img = (got.content as any[]).find((c) => c.type === "image");
console.log("get_design:", detail.type, detail.title, "| image:", img ? `${img.mimeType} ${Math.round(img.data.length * 0.75 / 1024)}KB` : "none", "| html chars:", detail.html?.length ?? 0);
const comp = JSON.parse(text(await client.callTool({ name: "search_designs", arguments: { query: "primary button", kind: "component", limit: 1 } })));
const cd = JSON.parse(text(await client.callTool({ name: "get_design", arguments: { id: comp.results[0].id, include_image: false } })));
console.log("component spec:", JSON.stringify(cd.spec).slice(0, 200));
const sim = JSON.parse(text(await client.callTool({ name: "find_similar", arguments: { id: first.id, limit: 3 } })));
console.log("similar:", sim.map((s: any) => `${s.type}:${s.similarity}`));
const apps = JSON.parse(text(await client.callTool({ name: "list_apps", arguments: {} })));
console.log("apps:", apps.apps.map((a: any) => `${a.name} (${a.platform}, ${a.screens} screens, ${a.flows} flows)`));
const app = JSON.parse(text(await client.callTool({ name: "get_app", arguments: { id: apps.apps[0].id } })));
console.log("app screens:", app.screens.length, "| tokens vars:", JSON.stringify(app.design_tokens?.cssVariables));
const flows = JSON.parse(text(await client.callTool({ name: "list_flows", arguments: {} })));
console.log("flows:", flows.flows.map((f: any) => `${f.name}: ${f.steps} steps`));
if (flows.flows.length) {
  const fr = await client.callTool({ name: "get_flow", arguments: { id: flows.flows[0].id } });
  const images = (fr.content as any[]).filter((c) => c.type === "image").length;
  console.log("get_flow:", JSON.parse(text(fr)).steps?.length, "steps,", images, "images");
}
const overview = JSON.parse(text(await client.callTool({ name: "library_overview", arguments: {} })));
console.log("overview keys:", Object.keys(overview).join(", "));
const col = JSON.parse(text(await client.callTool({ name: "save_to_collection", arguments: { id: first.id, collection: "Pricing ideas" } })));
console.log("collection:", col);
const projects = JSON.parse(text(await client.callTool({ name: "list_projects", arguments: {} })));
console.log("projects:", (projects.projects ?? projects).map((p: any) => `${p.slug ?? p.name}`));
const firstProject = (projects.projects ?? projects)[0];
if (firstProject) {
  const scoped = JSON.parse(text(await client.callTool({ name: "search_designs", arguments: { query: "hero", project: firstProject.slug, limit: 3 } })));
  console.log("search in project:", scoped.total);
  await client.close();
  const base = url.replace(/\/mcp\/?.*$/, "/mcp");
  const pc = new Client({ name: "smoke-project", version: "0.0.0" });
  await pc.connect(new StreamableHTTPClientTransport(new URL(`${base}/${firstProject.slug}`), { requestInit: { headers } }));
  console.log("project endpoint instructions:", (pc.getInstructions() ?? "").slice(0, 120).replace(/\n/g, " "));
  const ps = JSON.parse(text(await pc.callTool({ name: "search_designs", arguments: { query: "navigation", limit: 3 } })));
  console.log("project endpoint search:", ps.total, ps.results.map((r: any) => r.type));
  await pc.close();
} else {
  await client.close();
}
