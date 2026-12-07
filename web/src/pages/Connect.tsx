import { CodeBlock } from "../components/ui";
import { useApi } from "../hooks";

export default function ConnectPage() {
  const { data: health } = useApi<{ ok: boolean; auth: boolean }>("/api/health");
  const url = `${location.origin}/mcp`;
  const auth = health?.auth;
  const header = auth ? ` --header "Authorization: Bearer $DESIGN_LIBRARY_TOKEN"` : "";
  const tools = [
    ["search_designs", "Search screens, sections and components by meaning, keywords and filters"],
    ["get_design", "Image + description + measured spec (CSS/tokens in points) + HTML for one item"],
    ["find_similar", "Visually similar references (CLIP)"],
    ["list_sources / get_source", "Captured sites and apps, with their design tokens"],
    ["capture / job_status", "Queue captures of URLs you give it and follow progress"],
    ["list_collections / save_to_collection", "Boards of saved references"],
    ["library_overview", "Counts and filter values in use"],
  ];
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Connect Claude & agents (MCP)</h1>
        <p className="mt-1 text-sm text-zinc-500">
          The library is an MCP server at <code className="rounded bg-zinc-100 px-1">{url}</code> (Streamable HTTP).
          {auth ? " It requires the API token." : " No token is required (local mode)."}
        </p>
      </div>
      <div className="space-y-2">
        <div className="text-sm font-semibold">Claude Code</div>
        <CodeBlock code={`claude mcp add --transport http design-library ${url}${header}`} />
      </div>
      <div className="space-y-2">
        <div className="text-sm font-semibold">Other agents (JSON config)</div>
        <CodeBlock
          code={JSON.stringify(
            { mcpServers: { "design-library": { type: "http", url, ...(auth ? { headers: { Authorization: "Bearer <API_TOKEN>" } } : {}) } } },
            null,
            2,
          )}
        />
      </div>
      {auth && (
        <p className="text-sm text-zinc-500">
          Clients that can’t send headers can use <code className="rounded bg-zinc-100 px-1">{url}?token=&lt;API_TOKEN&gt;</code>.
        </p>
      )}
      <div className="space-y-2">
        <div className="text-sm font-semibold">Tools</div>
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white text-sm">
          {tools.map(([name, desc]) => (
            <div key={name} className="grid grid-cols-[220px_1fr] gap-3 border-b border-zinc-100 px-4 py-2.5 last:border-0">
              <code className="font-mono text-xs text-indigo-700">{name}</code>
              <span className="text-zinc-600">{desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
