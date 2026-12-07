# Design Library

A private design reference library, in the spirit of Refero and Mobbin, built for one team.

- **Capture websites** with Playwright at desktop, iPad and iPhone sizes, in light and dark mode. Each capture is a full-page screenshot that is split into **sections** (hero, pricing, FAQ…) and **components** (buttons, cards, inputs…), with their real CSS, sizes, colours and the page's design tokens (CSS variables, type scale, radii, shadows).
- **Import images** from URLs you choose (Pinterest pins, Dribbble shots, Behance projects, direct image links). The importer finds the largest original. You can also upload your own designs or real device screenshots.
- **Tag and describe** every screen with Claude (optional). It names the screen type, patterns, style and quality. For uploaded screenshots it also finds component boxes.
- **Search** by words and by look: local CLIP embeddings make "dark onboarding with illustration" work even on untagged images. Each item also lists visually similar items.
- **MCP server** at `/mcp` lets Claude Code, Claude Desktop or any MCP client search the library, view references as images, read component CSS and tokens, queue new captures and save items to collections.

Fidelity labels keep you honest about pixel accuracy:

| fidelity | meaning |
|---|---|
| `real-device` | captured from the real thing: Playwright renders or device screenshots. Sizes are exact; `scale` is pixels per point. |
| `design-file` | your own exports (Figma and similar) |
| `inspiration` | Dribbble, Pinterest and similar concept shots: good for style, not for measurements |

iOS app capture is planned but not built yet (see `docs/PLAN.md`). Android emulator capture is the next phase.

---

## Run it on your desktop (local mode)

This needs Node 20.10+ and pnpm. In WSL2 (Ubuntu):

```bash
git clone <this repo> design-library && cd design-library
```

```bash
pnpm install
```

```bash
pnpm browsers
```

`pnpm browsers` downloads Chromium for Playwright and its system libraries (it may ask for your sudo password).

```bash
pnpm build && pnpm start
```

Open **http://localhost:8787** in your Windows browser (WSL2 forwards localhost). Everything lives in `./data`: the embedded Postgres, the images and the CLIP model (about 150 MB, downloaded on the first search).

For Claude tagging, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. Without a key, captures, DOM sections and components, tokens and visual search all still work.

### Adding references

Open **+ Add references** in the web app, or use the CLI (stop `pnpm start` first: the local database allows one process at a time):

```bash
pnpm cli capture https://linear.app https://stripe.com/pricing --viewports desktop,mobile --scheme both
```

```bash
pnpm cli image https://www.pinterest.com/pin/123456789/ --fidelity inspiration
```

```bash
pnpm cli image https://dribbble.com/shots/123-Some-Shot --all
```

`--all` imports every large image on the page, not just the main one.

### Sites behind a login (Pinterest boards, Dribbble, your own apps)

```bash
pnpm cli login https://www.pinterest.com
```

This opens a real browser window (WSLg on Windows 11). Sign in, then close the window. The session is saved to `data/auth/pinterest.com.json` and is used for every capture or import on that domain.

### Development

```bash
pnpm dev
```

This runs the API on :8787 with reload, plus the Vite web app on :5173.

```bash
pnpm typecheck && pnpm test
```

---

## Connect Claude (MCP)

```bash
claude mcp add --transport http design-library http://localhost:8787/mcp
```

If you set `API_TOKEN`:

```bash
claude mcp add --transport http design-library http://localhost:8787/mcp --header "Authorization: Bearer $API_TOKEN"
```

The **Connect** page in the web app shows the exact URL and a JSON config for other clients.

| tool | what it does |
|---|---|
| `search_designs` | text and visual search with filters (kind, platform, type, fidelity, style) |
| `get_design` | full detail plus the image itself, so the agent sees it: CSS, HTML, tokens, colours, sections and components |
| `find_similar` | visually similar items |
| `list_sources` / `get_source` | captured sites and apps, with design tokens and CSS variables |
| `capture` | queue a website capture or image import |
| `job_status` | progress of queued captures |
| `list_collections` / `save_to_collection` | organise references (a collection is created on first use) |
| `library_overview` | counts and facets, so an agent knows what is there |

Example prompts: *"Find three pricing sections with a highlighted middle plan and build ours in the same spirit"*, *"Get the button specs from the Orbit capture and turn them into Tailwind classes"*.

---

## Cloud mode (Netlify + R2), optional

The web app, API and MCP endpoint can run on Netlify, so agents can reach the library from anywhere. **Captures still run on your desktop**: Playwright and CLIP are too heavy for serverless functions. The desktop worker and Netlify share one Postgres database and one R2 bucket.

```
Netlify (web app + /api + /mcp + /files)  ──┐
                                            ├──  Postgres (Netlify DB / Neon, pgvector)
Desktop: pnpm worker (Playwright, CLIP, Claude) ──┘    + Cloudflare R2 (images)
```

1. **Database.** Add Netlify DB to the site, or use any Postgres with pgvector, and copy the connection string.
2. **R2.** Create a bucket and an API token with read/write access to it. Optionally enable public access (r2.dev or a custom domain) and set `R2_PUBLIC_BASE_URL`, so images don't pass through the function.
3. **Netlify site env vars:** `DATABASE_URL` (automatic with Netlify DB), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` and **`API_TOKEN`**. Set the token, or anyone with the URL can read your library.
4. **Deploy.** Connect the repo; `netlify.toml` already sets `pnpm build`, `web/dist` and the function.
5. **Desktop.** Put the same `DATABASE_URL` and `R2_*` values (plus `ANTHROPIC_API_KEY`) in `.env`, then run:

   ```bash
   pnpm migrate
   ```

   ```bash
   pnpm worker
   ```

   Captures queued from the web app or MCP are picked up whenever the worker is running.

Limits to know about:

- **Uploads.** Netlify functions accept request bodies up to about 6 MB, so upload large screenshots through the local app, or upload fewer at a time.
- **Search.** Search on Netlify is keyword-only, because the function can't load CLIP. Visual similarity (`find_similar`, related items) still works, because the embeddings were computed by the worker.

To test cloud mode locally without a real Postgres:

```bash
pnpm tsx scripts/pg-server.ts
```

Then run with `DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres`.

---

## Layout

```
src/
  config.ts           env settings (see .env.example)
  db/                 Drizzle schema + client (PGlite locally, node-postgres in cloud)
  storage/            local disk or R2
  jobs.ts             Postgres job queue (FOR UPDATE SKIP LOCKED)
  queries.ts          search, items, sources, collections
  server/app.ts       Hono REST API + /mcp + /files
  server/mcp.ts       MCP tools
  worker/             capture-website, import-image, enrich (Claude), embed (CLIP), image utils
  cli.ts, start.ts    CLI and local server entry points
web/                  React + Tailwind web app
netlify/functions/    Netlify entry (same Hono app)
drizzle/              SQL migrations
test/                 unit tests + a fixture site
```
