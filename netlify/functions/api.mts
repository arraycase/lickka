/**
 * Netlify Function: serves the REST API, the MCP endpoint (/mcp) and image files (/files/*).
 * Requires DATABASE_URL (or Netlify DB's NETLIFY_DATABASE_URL) and R2 settings in the site env.
 */
import { createApp } from "../../src/server/app.js";

const app = createApp();

export default (req: Request) => app.fetch(req);

export const config = {
  path: ["/api/*", "/mcp", "/mcp/*", "/files/*"],
};
