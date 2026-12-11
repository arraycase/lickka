# Design Library

A private design reference library, in the spirit of Refero and Mobbin, built for one team.

The web app follows Mobbin's structure:

- **Apps** (iOS / Android) and **Sites** (web). Each one has an icon, a category and a tagline.
- **Versions**: every capture or upload date is a version of the app.
- **Screens**, tagged with **screen patterns** (Login, Onboarding, Checkout, Pricing…) and the **UI elements** they contain.
- **Sections** (sites only): every page is cut into navigation, hero, logo cloud, features, stats, testimonials, pricing, FAQ, CTA, newsletter, footer and more. Each section is stored on its own with its layout (grid, split, centred…), column count, background colour, heading and what it contains. A nav or footer repeated on every page is stored once; the other pages link to it ("same section on N pages").
- **UI Elements**: the components cut out of each screen (buttons, cards, inputs…).
- **Projects**: a named group of collections and whole apps for one product, with a brief for agents. Each project has its own MCP endpoint, so an agent can be pointed at just that project.
- **Flows**: ordered screen sequences such as "Creating an account", with a note on each step.

Browsing works the same way as on Mobbin:

- Pick a platform, then the Apps / Screens / UI Elements / Flows tabs.
- The Filter dialog has grouped checkboxes with counts.
- Search with ⌘K (or Ctrl+K or `/`).
- Clicking a screen opens it in a modal: arrow keys step through screens, and boxes are drawn over its sections and components. The modal also shows its CSS, design tokens and similar screens.
- Collections hold the screens and elements you save. Projects group collections.
- Sites get a **Sections** tab: one card per section type, and on each site page the sections grouped by type.

- **Capture websites** with Playwright at desktop, iPad and iPhone sizes, in light and dark mode. Each capture is a full-page screenshot that is split into **sections** (hero, pricing, FAQ…) and **components** (buttons, cards, inputs…), with their real CSS, sizes, colours and the page's design tokens (CSS variables, type scale, radii, shadows).
- **Import images** from URLs you choose (Pinterest pins, Dribbble shots, Behance projects, direct image links). The importer finds the largest original. You can also upload your own designs or real device screenshots.
- **Classify automatically.** Without any API key, websites get a category guessed from their words (Finance, Developer Tools, Business…), screen patterns from their headings and forms, section types from the page structure, and style tags (light/dark, gradient, colourful, minimal) from measured colours.
- **Design type and style, free.** Every screen or image gets a design type (App Screen, Website, Dashboard & Web App, UI Kit & Components, Icon Set, Illustration, 3D Render, Logo & Branding, Poster & Graphic, Photo, Typography, Wireframe) and visual styles (minimal, bold, glassmorphism, brutalist, flat, editorial…). It uses the local CLIP model, with no API calls. Unsure results are flagged **To review**. Your corrections in the item viewer ("Type & style") are kept and teach the classifier: images that look like a corrected one follow your label. See [How classification works](#how-classification-works).
- **Tag and describe** every screen with Claude (optional, needs `ANTHROPIC_API_KEY`). It names the screen type, patterns, style and quality, and overrides the rule-based category. For uploaded screenshots it also finds component boxes.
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
sudo apt install -y ffmpeg
```

ffmpeg turns recordings and uploaded videos into MP4s that play in every browser. Without it, scroll-throughs are kept as WebM, sections get no clips, and video uploads are refused.

```bash
pnpm build && pnpm start
```

Open **http://localhost:8787** in your Windows browser (WSL2 forwards localhost). Everything lives in `./data`: the embedded Postgres, the images and the CLIP model (about 150 MB, downloaded on the first search).

For Claude tagging, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. Without a key, captures, DOM sections and components, tokens and visual search all still work.

### Adding references

Open **Add** in the web app. It has three tabs:

- **Website**: page URLs, devices and light/dark. Tick "Save as a flow" to keep the pages in order as one flow per device.
- **Image URLs**: Pinterest, Dribbble and similar.
- **Upload**: screenshots, illustrations and video files (MP4, MOV, WebM). Give an app name, platform and category. Uploading again under the same app name adds a new version. Tick "Save as a flow" to keep the files in name order as a flow. A direct link to a video file under **Image URLs** imports it as a video.

### Videos of websites

Every website capture, at desktop and mobile size, also records its motion in a real browser: one short clip per interaction, full-frame and sharp (2× on desktop), filed under **Videos** by kind:

- **Page load**: the page appearing from blank, until its intro animation settles.
- **Hover**: moving across the navigation (mega menus), and over each section's cards.
- **Click**: menu buttons, tabs, toggles, accordions and other buttons that don't leave the page.
- **Cursor**: the pointer gliding over the hero and footer, for cursor-follow and parallax effects.
- **Scroll reveal**: a slow, eased mouse-wheel scroll through each section, so reveal, pinned and scroll-linked animations play (smooth-scroll libraries only follow wheel input).
- **Carousel**: the next arrow pressed a few times.
- **Page transition**: clicking one internal nav link and coming back.
- **Scroll-through**: a slow scroll of the whole page on a fresh load.

The recorder watches the page while it films and keeps a clip only if something actually moved. Each section also plays its own first clip as **Interaction**. Recording needs **ffmpeg** (`winget install Gyan.FFmpeg`, or set `FFMPEG_PATH`).

A drawn pointer shows what was hovered or tapped. Links and submit buttons are never clicked. If a click leaves the page anyway, the recorder goes back. Recording runs as its own job after the screenshots, so pages show up first. To record an older capture, or to record it again, use **⋯ → Record videos** on the page.

Illustrations, 3D, posters and icons are sorted onto the **Illustrations** page by the classifier, whether they were uploaded as images or as videos.

On an app's page, **Create flow** lets you pick screens in order to build a flow by hand.

You can also use the CLI (stop `pnpm start` first: the local database allows one process at a time):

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

## How classification works

All of it runs locally and costs nothing. Claude is optional on top.

1. **Zero-shot CLIP.** Each image's CLIP embedding (already computed for search) is compared with a few text prompts per design type and per style (`DESIGN_TYPE_DEFS` and `VISUAL_STYLE_DEFS` in `src/taxonomy.ts`). The closest type wins. A style is only given when it matches better than a description of an ordinary design.
2. **Facts.** A page captured from a URL can only be a website or a web app. A phone-shaped image leans towards an app screen. Colours (dark/light, colourful/monochrome) are measured from the pixels.
3. **Your examples.** Correcting a type or style, or pressing **Looks right**, stores the label. New and similar existing images are re-scored with your labelled lookalikes voting; the more and closer they are, the more they count. Labels you set are never overwritten.
4. **Claude (optional).** With `ANTHROPIC_API_KEY` set, Claude also names the design type, and its answer wins over CLIP's, but never over yours.

Results are flagged for review when the top type is under 50% or a close second exists. Re-run everything after changing prompts with `pnpm cli classify` (or `POST /api/classify`). Check accuracy on the bundled test pages with `node scripts/classify-eval.mjs` (server running). Score a folder of your own images with `pnpm tsx scripts/classify-folder.ts <folder>`.

On the bundled test pages (uploaded as plain images, with no hints), zero-shot gets 9 of 11 design types right. The two misses (a glass-style landing page and a brutalist page, read as UI kit and poster) are flagged for review. After correcting them, a lookalike page is classified correctly.

## Connect Claude (MCP)

```bash
claude mcp add --transport http design-library http://localhost:8787/mcp
```

If you set `API_TOKEN`:

```bash
claude mcp add --transport http design-library http://localhost:8787/mcp --header "Authorization: Bearer $API_TOKEN"
```

The **Connect** page in the web app shows the exact URL and a JSON config for other clients.

### One project per agent

Create a project on the **Projects** page (a name, a brief such as "calm, light fintech UI, prefer split heroes", and the collections and apps it uses). It gets its own endpoint:

```bash
claude mcp add --transport http fintech-app http://localhost:8787/mcp/fintech-app
```

An agent connected there only sees that project's references, and the brief is sent as the server's instructions. On the main `/mcp` endpoint, agents can call `list_projects` and pass `project` to any search or list tool instead.

| tool | what it does |
|---|---|
| `search_designs` | text and visual search with filters (kind including `video`, `has_video`, `interaction`, platform, design type, screen pattern, UI element, app category, fidelity, styles). `interaction` finds UI interaction videos: `ui-interaction` (saved/uploaded animations), `hover`, `click`, `intro`, `scroll-reveal`, `carousel`, `cursor`, `transition`, or `any`. Results carry `video_url` and the interaction kind when there is a recording |
| `get_design` | full detail plus the image itself, so the agent sees it: CSS, HTML, tokens, colours, sections, components, its app and the flows it is in |
| `find_similar` | visually similar items |
| `list_apps` / `get_app` | apps and sites with category, versions, screens, flows, design tokens / CSS variables and, for sites, the section library grouped by type |
| `list_flows` / `get_flow` | flows (onboarding, checkout…) and their ordered steps, with step images |
| `capture` | queue a website capture (optionally as a named flow) or an image import; image imports also take video and GIF links and pages with video shots (Dribbble, Behance) |
| `upload_media` | add images, GIFs or videos sent inline as base64 (up to 3 MB each); videos and animated GIFs go to UI Interactions |
| `job_status` | progress of queued captures |
| `list_collections` / `save_to_collection` | organise references (a collection is created on first use) |
| `list_projects` / `get_project` | projects, their brief, collections and apps |
| `library_overview` | counts and facets, so an agent knows what is there |

`library_overview` also counts interaction videos by kind.

### UI Interactions

The **UI Interactions** page collects animations: videos and animated GIFs you upload, drop or save with the browser extension, plus the hovers, clicks, page loads, scroll reveals, carousels, cursor effects and page transitions recorded on captured websites. Uploads of any size work (large files go up in 4 MB parts, up to 400 MB a video). Animated GIFs are turned into videos. Choose "Other clips" when uploading, or use the item's menu, to keep a video out of UI Interactions (it stays under Videos).

The browser extension (1.1) saves videos too: hover a video and click **Save video**, right-click it, or pick it in the toolbar popup. Videos that stream (no file to download) are recorded in the page for up to 15 seconds. After pulling, reload the extension in `chrome://extensions`.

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

   On Windows you can run it in the background instead, so it starts when you log in and restarts if it crashes (no admin rights needed; log in `logs\worker.log`):

   ```powershell
   pnpm service:install
   ```

   Then `pnpm service:status`, `pnpm service:stop` (finishes the current job first; add `-- -Force` to stop at once), `pnpm service:start` and `pnpm service:uninstall`.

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
  taxonomy.ts         Mobbin-style vocabularies: app categories, screen patterns, UI elements, flow types
  queries.ts          search, items, collections
  library.ts          apps (with versions and previews), flows, facets, search suggestions
  captures.ts         queue website captures, optionally as flows
  server/app.ts       Hono REST API + /mcp + /files
  server/mcp.ts       MCP tools
  worker/             capture-website, import-image, enrich (Claude), embed (CLIP), image utils
  cli.ts, start.ts    CLI and local server entry points
web/                  React + Tailwind web app (pages/: Browse, AppPage, FlowPage, Collections, Activity, Connect)
netlify/functions/    Netlify entry (same Hono app)
drizzle/              SQL migrations
test/                 unit tests + a fixture site
```
