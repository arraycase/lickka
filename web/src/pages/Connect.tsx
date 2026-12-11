import { Link } from "react-router";
import { AccessTokens } from "../components/AccessTokens";
import { CodeBlock } from "../components/ui";
import { useApi } from "../hooks";
import type { Project } from "../api";

export default function ConnectPage() {
  const { data: health } = useApi<{ ok: boolean; auth: boolean }>("/api/health");
  const { data: projects } = useApi<Project[]>("/api/projects");
  const url = `${location.origin}/mcp`;
  const auth = health?.auth;
  const header = auth ? ` --header "Authorization: Bearer $DESIGN_LIBRARY_TOKEN"` : "";
  const tools = [
    ["search_designs", "Search screens, sections and components by meaning and keywords, filtered by screen pattern, UI element, category, platform"],
    ["get_design", "The image itself + measured spec (CSS / tokens in points) + HTML for one screen or element"],
    ["find_similar", "Visually similar references"],
    ["list_apps / get_app", "Apps and sites with versions, screens, flows and design tokens"],
    ["list_flows / get_flow", "Ordered screen sequences (onboarding, checkout…) with step images"],
    ["capture / job_status", "Queue captures of URLs you give it (optionally as a flow) and follow progress"],
    ["list_collections / save_to_collection", "Boards of saved references"],
    ["list_projects / get_project", "Projects: groups of collections and apps an agent can be pointed at"],
    ["library_overview", "What is in the library: counts per pattern, element, flow type, category"],
  ];
  return (
    <div className="max-w-3xl space-y-10 pb-24 pt-[21px]">
      <div>
        <h1 className="text-[16px] font-medium ">Connect agents</h1>
        <p className="text-grey mt-1 text-[13px] leading-relaxed">
          The library is an MCP server at <code className="glass-well rounded-md px-1.5 py-0.5 text-ink">{url}</code>. Claude and other agents can
          search it, look at the screens, read exact specs and save references.
          {auth ? " It needs an access token: make one below." : " No token is required in local mode."}
        </p>
      </div>
      <AccessTokens />
      <section className="space-y-3">
        <h2 className="text-[17px] font-semibold">Claude Code</h2>
        <CodeBlock code={`claude mcp add --transport http design-library ${url}${header}`} />
      </section>
      <section className="space-y-3">
        <h2 className="text-[17px] font-semibold">Other clients (JSON)</h2>
        <CodeBlock
          code={JSON.stringify(
            { mcpServers: { "design-library": { type: "http", url, ...(auth ? { headers: { Authorization: "Bearer <YOUR_TOKEN>" } } : {}) } } },
            null,
            2,
          )}
        />
        {auth && (
          <p className="text-[13px] text-muted">
            Clients that can’t send headers can use <code className="glass-well rounded px-1">{url}?token=&lt;YOUR_TOKEN&gt;</code>.
          </p>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-[17px] font-semibold">Scope an agent to one project</h2>
        <p className="text-[14px] leading-relaxed text-muted">
          Every project has its own endpoint at <code className="glass-well rounded px-1">{url}/&lt;project&gt;</code>. An agent
          connected there only sees that project’s collections and apps, and gets the project brief as its instructions.
          On the main endpoint, agents can also pass <code className="glass-well rounded px-1">project</code> to any search or list tool.
        </p>
        {projects && projects.length > 0 ? (
          <div className="glass divide-y divide-black/[0.05] overflow-hidden rounded-[24px]">
            {projects.map((p) => (
              <div key={p.id} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[200px_1fr] sm:gap-4">
                <Link to={`/projects/${p.slug}`} className="text-[13.5px] font-medium hover:underline">{p.name}</Link>
                <code className="truncate font-mono text-[12.5px] text-muted">{`${url}/${p.slug}`}</code>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-muted">
            No projects yet. <Link to="/projects" className="text-ink underline">Create one</Link> to get a scoped endpoint.
          </p>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-[17px] font-semibold">Tools</h2>
        <div className="glass divide-y divide-black/[0.05] overflow-hidden rounded-[24px]">
          {tools.map(([name, desc]) => (
            <div key={name} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[240px_1fr] sm:gap-4">
              <code className="font-mono text-[12.5px] font-medium">{name}</code>
              <span className="text-[13.5px] text-muted">{desc}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-[17px] font-semibold">Try asking</h2>
        <ul className="space-y-2 text-[14px] text-ink-2">
          <li>“Find three pricing sections with a highlighted middle plan and build ours in the same spirit.”</li>
          <li>“Show me onboarding flows from finance apps and summarise the patterns.”</li>
          <li>“Get the button and input specs from the Orbit site and turn them into Tailwind classes.”</li>
        </ul>
      </section>
    </div>
  );
}
