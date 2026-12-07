# Design Reference Library: Plan

A private, personal-use design library, similar to Refero and Mobbin. It captures screens from websites and apps, plus inspiration images. It breaks screens into sections and components and tags everything. Images are labelled by how exactly they can be measured. An MCP server makes the library available to Claude and other agents.

## Decisions so far

| Topic | Decision |
|---|---|
| Use | Personal and internal only, never public. Terms of service are not a concern. |
| Scope now | **Web + Android + inspiration sources (Dribbble, Pinterest) + Figma/uploads** |
| iOS | **Deferred.** Stays in the plan (see "iOS: later"). |
| App Store screenshots | Rejected: marketing images, not real screens |
| Hosting | **Netlify** (existing $20 Pro plan) for the web app, API Functions and the MCP server. **Cloudflare R2** (free, no download fees) for images. |
| Database | Postgres + pgvector (Netlify DB / Neon). Fallback: Cloudflare D1 + Vectorize. Database access goes through Drizzle so it can be switched. |
| Capture box | The user's **Windows desktop** (with WSL2). Runs Playwright, the Android emulator, scrapers and enrichment. |
| Users of the MCP server | Claude (Code, Desktop, claude.ai) and other agents |
| Accounts | Normal Dribbble and Pinterest accounts. No Mobbin or Refero. |

## Architecture

```
 Windows desktop = capture box                    Cloud
 ┌─────────────────────────────────┐             ┌─────────────────────────────────┐
 │ capture program (polls for jobs) │◀── jobs ─── │ Netlify: web app (React)        │
 │ ├ Playwright: websites           │             │ Netlify Functions: API + MCP    │
 │ ├ Playwright: Dribbble/Pinterest │── upload ─▶ │ Postgres + pgvector (data,      │
 │ ├ Android emulator (WHPX)        │             │   search, job list)             │
 │ └ enrichment: Claude API, crops, │             │ Cloudflare R2: images           │
 │   colours, embeddings, previews  │             └─────────────────────────────────┘
 └─────────────────────────────────┘
```

All heavy work runs on the capture box. The cloud only stores data and serves the library app and the MCP server.

## Data model

```
Source (app / website / dribbble shot / pin / figma file) + platform
 └─ CaptureSession (device, viewport, light/dark, language, date, app version)
     └─ Screen (image, element tree, text, colours, screen type, tags, embedding, fidelity)
         ├─ Section   (hero, pricing, FAQ, footer, header, list, sheet…)
         └─ Component (button, card, tab bar, input, modal…: crop + box + styles + spec)
 └─ Flow (an ordered list of screens: onboarding, sign-up, checkout, paywall…)
Collection (boards)   Design (our own uploads / Figma frames, marked as internal)
```

**Fidelity label** (a filter in the app and in the MCP server):
- `real-device`: lossless screenshots at real device or viewport resolution. Exact measurements, in points, dp or px.
- `design-file`: Figma. Exact values come straight from the file.
- `inspiration`: Dribbble, Pinterest, Behance. Good for mood and style; measurements are approximate.

## Capture

**Web (Playwright)**
- Viewports: desktop 1440, tablet, mobile (Playwright's built-in phone profiles). Light and dark mode.
- Before each screenshot: scroll to load late images, turn off animations, close cookie banners, wait until the network is quiet.
- Store a full-page screenshot plus the DOM (boxes, computed styles, HTML).
- Several pages per site: read the sitemap and navigation, then let Claude choose the key pages.
- Logged-in pages: save the login session once and reuse it.

**Android (emulator on the Windows desktop)**
- Android emulator with a Google Play image, running on Windows' built-in virtualisation (WHPX). Install apps through the Play Store with a dedicated Google account, or from APK files.
- Control: `adb` or Appium UiAutomator2. Screenshots with `screencap`. Element tree with `uiautomator dump`, which gives boxes for components.
- Variations: dark mode (`cmd uimode night yes`), font scale, language, device profiles.
- Problems: apps that block screenshots, and apps that detect root or emulators. Fallbacks: a real Android phone, or a screen recording.

**Inspiration**
- Pinterest boards, with the saved login. Follow pins back to the original page (Dribbble/Behance) for full-size images.
- Dribbble shots and profiles: the largest image the page shows.
- Chrome extension: a "Save to library" button on any image or page section.

**Uploads**
- Images, plus screen recordings that the pipeline cuts into unique screens.
- Figma import: Apple's iOS UI kit, community files, our own designs.

## Explorer agent (one design for web, Android, and iOS later)

A common driver interface: `screenshot() / tree() / tap(id|xy) / type() / scroll() / back()`.

The loop:
1. Observe: screenshot plus a shortened element tree.
2. Claude chooses the next action, working towards a goal.
3. Act, and record the step in the action log (this becomes the Flow).
4. Remove duplicate states using image and tree fingerprints.
5. Stop when the step budget runs out.

Safety rules: no purchases, no posting, test accounts only.

## Enrichment

1. Remove near-duplicate images.
2. Claude tags each screen (strict output schema): screen type, patterns, elements, description, quality.
3. Split into sections. Web: candidate blocks from the DOM, then Claude labels them. Mobile: group from the element tree.
4. Find components. Use DOM or element-tree boxes where they exist; otherwise Claude marks boxes on the image.
5. Spec in points, dp or px: colours, fonts, spacing, corner radius.
6. Read the visible text, create image and text embeddings, and make previews in several sizes.

## Library app

- Browse and filter by platform, type, colour, light/dark, fidelity and source.
- Hybrid search (keyword + meaning), "find similar", search by uploaded image.
- Flow viewer, side-by-side comparison, collections, notes.
- Capture requests and job progress.

## MCP server (Netlify Function, Streamable HTTP, OAuth limited to our accounts)

Tools:
- `search_screens`, `search_components`
- `get_screen`, `get_component`
- `find_similar`, `get_flow`
- `get_design_tokens`, `get_internal_guidelines`
- `request_capture`, `capture_status`
- `save_to_collection`

Results return small previews plus structured specs. Full images only when asked for.

## Repo layout (TypeScript monorepo; Python only where needed)

```
apps/web            library app (React + Vite)
apps/api            Netlify Functions: REST API + MCP server
packages/db         Drizzle schema + migrations
packages/taxonomy   screen / section / component / flow categories
packages/driver     common driver interface + explorer agent
workers/capture     capture program for the desktop: web, android, scrapers, enrichment
extension/chrome    "Save to library" extension
plugin/figma        Figma import / save
```

## Phases

| Phase | Scope |
|---|---|
| P0 | Look at what's installed on the desktop. Set up the repo, database schema, R2, Netlify, categories, sign-in. |
| P1 | Library app + manual upload + enrichment (Claude tagging, fidelity labels, specs) |
| P2 | Dribbble and Pinterest scrapers + Chrome extension |
| P3 | MCP server v1 |
| P4 | Website capture: all viewports, sections, components, multi-page crawl |
| P5 | Android emulator + explorer agent |
| P6 | Figma import, flows, find-similar |
| Later | iOS (below) |

## iOS: later (findings so far)

- The iOS Simulator **cannot** run App Store apps. It has no App Store, and App Store apps are encrypted iPhone (ARM) builds. The user's macOS VM (Windows → WSL2 → KVM) is the Intel version with no graphics card access. Simulator performance is untested.
- The VM *can* build WebDriverAgent once. It *may* run the Simulator for our own apps, open-source apps, Apple's built-in apps, a native component gallery, and iOS Safari.
- Real App Store apps need a real iPhone or a rented cloud iPhone:
  - **Recommended:** a used iPhone 11/12 (about $100–150) plugged into Windows. Use `pymobiledevice3` for screenshots and `go-ios` to run WebDriverAgent.
  - **Alternative:** BrowserStack App Live (paid) can install App Store apps on real cloud iPhones.

## Desktop check (first task in a local session)

Look at the machine, record what's there, and recommend what to use:
- CPU, RAM, free disk, graphics card, Windows version
- Virtualisation: Hyper-V / WHPX available? Already used by WSL2?
- WSL distro(s) and version; is Docker present?
- Already installed: Node, pnpm, Python, Git, Android SDK / Android Studio / emulator, adb, Chrome, Playwright
- macOS VM: KVM tool (OSX-KVM / Docker-OSX), macOS + Xcode version. Run the Simulator test: `xcrun simctl boot …` then `xcrun simctl io booted screenshot`.
- Netlify plan type (credit-based or older fixed-limit) and the Netlify CLI
- Where the code should live (a Windows folder or a WSL folder)
