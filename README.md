[![Build](https://github.com/laststance/corelive/actions/workflows/build.yml/badge.svg)](https://github.com/laststance/corelive/actions/workflows/build.yml)
[![Lint](https://github.com/laststance/corelive/actions/workflows/lint.yml/badge.svg)](https://github.com/laststance/corelive/actions/workflows/lint.yml)
[![Test](https://github.com/laststance/corelive/actions/workflows/test.yml/badge.svg)](https://github.com/laststance/corelive/actions/workflows/test.yml)
[![Typecheck](https://github.com/laststance/corelive/actions/workflows/typecheck.yml/badge.svg)](https://github.com/laststance/corelive/actions/workflows/typecheck.yml)

# 🚧 It is a work in progress 🚧

Use **CoreLive for Mac** to write and check off tasks in LiveEditor, even offline. Sign in and connect your Mac to revisit completed tasks in **CoreLive Dashboard**. Use the yearly heatmap or the 7-day and 30-day charts to open a day’s entries. Search the completion journal by title, select a category from the sidebar, or narrow the results to a date range.

> **⚠️ Pre-launch — there are no users yet.** Breaking changes are fine, anywhere. Reshape the database, Drizzle schema, APIs, or any other element freely and abruptly — there is **no need to keep existing data or maintain backward compatibility**, except the owner's local desktop workspace, which must migrate losslessly (#216). Every schema change still ships as a generated migration (CI fails when `apps/web/src/db/schema.ts` and `apps/web/drizzle/` disagree): run `pnpm db:generate`, commit the SQL, then reset the database (`pnpm db:reset`) — a reset only replays the committed migrations.

## Documentation

The design system (typography, color, motion, voice) is in **[`DESIGN.md`](DESIGN.md)**. The product roadmap is in [`docs/ROADMAP.md`](docs/ROADMAP.md), and per-feature design notes live under [`docs/design/`](docs/design/) and [`docs/designs/`](docs/designs/) (including the [offline-first desktop editor](docs/designs/offline-first-desktop-editor.md) design, #216). See [`docs/settings-audit.md`](docs/settings-audit.md) for settings consumers, and [`AGENTS.md`](AGENTS.md) for development and same-PR resolution rules. Release changes are recorded in [`CHANGELOG.md`](CHANGELOG.md).

Connect your local AI agent to CoreLive on the same Mac to read and edit notes, manage tasks and categories, inspect completion history, or export a day’s activity card. Dashboard Appearance follows the connected account across browsers. Follow the steps for your client in [Use CoreLive from an AI agent](docs/mcp.md). The [glossary](GLOSSARY.md) defines drafts and completions, the [design decision](docs/adr/0001-same-mac-mcp.md) explains how edits are saved, and the [QA report](docs/qa/same-mac-mcp.md) lists the checks run for each client.

Categories organize writing and completed history in two levels:

- Create a main category or choose a main category as its parent to create a subcategory, such as `Work / CoreLive`. The sidebar shows both levels; Manage categories lets you rename, recolor, move, or promote them. A main category with children must have those children moved or promoted before it can become a subcategory. The default `General` category stays a main category and cannot be deleted.
- In the desktop LiveEditor picker, search by the main or subcategory name, select the full displayed path, or use **Create category…** and **Manage categories…** without leaving the editor. Category changes work offline and sync after you sign in and connect this Mac.
- Mark a category **For notes** to write freely in it: `⌘ Enter` starts a new line there and completes nothing. The mark stays on that Mac.
- **File → Open File…** (`⌘O`) opens a UTF-8 text file as a note of its own. **Save to File** (`⌘S`) writes the selected note to its file, or asks for one; CoreLive asks before it overwrites a change another app made. The note also stays in CoreLive.
- **Settings → LiveEditor → Daily lines** adds the same lines to a note once a day. Lines that are still open are not added twice.
- **Details → Recent completions** can undo any completion made on that Mac, with no time limit.
- Completed-history filters include a main category's direct entries and its subcategories. Weekly summaries, daily detail, and year in review group totals by main category with an optional subcategory breakdown. Moving a subcategory changes the grouping of past entries under the current hierarchy; their dates stay the same.
- Deleting a category moves its direct entries to the destination shown in the confirmation, preserving the entries and their dates. The initial destination is the parent for a subcategory and `General` for a main category. Children of a deleted main category become main categories with their entries still attached; rename any child that conflicts with another main category before deleting.
- Writing stays in the desktop app on each Mac. When a category is deleted, the desktop editor keeps the removed category's writing and lets you confirm **Move writing** in Details; connected Macs sync category changes in the background. While visible, Dashboard checks categories and activity every 15 seconds and on window focus. It skips an overlapping refresh and refreshes the journal when either result changes. See the [offline LiveEditor guide](docs/offline-liveeditor.md) for the device workspace, synchronization, export, recovery, backup and downgrade instructions.

## Platform Support

- **CoreLive Dashboard** runs in the browser at [corelive.app](https://www.corelive.app/).
- **CoreLive Desktop** runs on Apple Silicon Macs with macOS 13 or later.

## Getting Started

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and [Docker Compose](https://docs.docker.com/compose/install/)
- [Node.js](https://nodejs.org/) (26.12.1; pinned in `mise.toml` and CI)
- [mise](https://mise.jdx.dev/getting-started.html), installed and activated in your shell so all development commands use the pinned Node.js version
- [pnpm](https://pnpm.io/)
- [Clerk](https://clerk.com/)
- [ngrok](https://ngrok.com/) (for local development see [Clerk docs](https://clerk.com/docs/webhooks/sync-data#set-up-ngrok))

### Install dependencies

1. Clone the repository
2. Run `mise install` to install the pinned Node.js version
3. Run `mise exec -- pnpm install` to install the dependencies

The commands below assume mise is activated in your shell. After `mise install`, confirm that `node --version` prints `v26.12.1` before continuing.

### Headless development and QA

Use `pnpm dev` with `pnpm qa:browser open` for an isolated headless browser on
the public landing page (`/`). `pnpm qa:browser snapshot`, `screenshot`, `video-start`,
and `close` operate without taking over the Mac's desktop. See
[Headless development](docs/headless-development.md) for setup, CLI examples,
Hammerspoon/accessory-mode limitations, and native QA isolation.

Desktop editor and Settings states need no dev server, database or account. Build
the bundled files once, then render every state headlessly (details and the
interactive variant are in [Desktop states in two commands](docs/headless-development.md#desktop-states-in-two-commands)):

```bash
pnpm electron:build:ts
pnpm qa:offline-editor --fixture all --screenshots .gstack/qa-reports/desktop
```

### Workspace layout

One root pnpm lockfile owns all workspaces. Root commands delegate to their app;
`pnpm dev` starts Dashboard. `pnpm electron:dev` starts Dashboard and CoreLive for Mac. The desktop editor and Settings run from bundled files. Sign-in and sync use the Dashboard server. See [`apps/web/AGENTS.md`](apps/web/AGENTS.md) for Next.js development instructions.

| Directory                   | Responsibility                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `apps/web`                  | CoreLive Dashboard (`@corelive/dashboard`), oRPC, Drizzle schema, migrations and tests                             |
| `apps/desktop`              | Electron main/preload, the extension for Chrome, macOS packaging and native unit tests                             |
| `packages/desktop-contract` | Browser-safe IPC/preload contracts and native constants used by both apps                                          |
| `packages/live-editor`      | Shared theme, UI primitives and editor-neutral helpers (the editor itself lives in `apps/desktop/renderer/editor`) |
| `assets`                    | Canonical icons and shortcut sounds; app outputs are generated                                                     |
| `scripts`                   | Workspace, asset, environment and Headless QA orchestration                                                        |

Run `pnpm install --frozen-lockfile` from the root. App prebuild hooks generate
icons/sounds even in a clean checkout. `pnpm clean` removes compiled outputs;
`pnpm check:workspace` rejects old app paths and nested lockfiles. Desktop release
version, `main`, build resources and artifacts belong to `apps/desktop`; release
outputs are under `apps/desktop/dist`. Vercel deploys Dashboard independently from the macOS app.

Configure Vercel's project Root Directory as `apps/web`, with files outside the root enabled
for the shared contracts and asset generator. Run Vercel commands with
`--scope laststance`; Preview protection remains enabled.

### Environment Variables

1. Copy `.env.example` to `apps/web/.env` and fill in your values.
2. For an existing root `.env`, run `pnpm setup:env` once; it preserves the root file and never overwrites existing app files.
3. Keep desktop signing configuration in `apps/desktop/.env`. No environment files are committed.

All Next.js environment variables are loaded and validated via `apps/web/src/env.mjs` using `@t3-oss/env-nextjs`. The app will fail to start if required variables are missing or invalid.

#### Next.js (Required)

| Variable                                       | Side   | Description                              |
| ---------------------------------------------- | ------ | ---------------------------------------- |
| `POSTGRES_PRISMA_URL`                          | Server | PostgreSQL connection string             |
| `WEBHOOK_SECRET`                               | Server | Clerk webhook signing secret             |
| `CLERK_SECRET_KEY`                             | Server | Clerk API secret key                     |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`            | Client | Clerk publishable key                    |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`                | Client | Sign-in page path (e.g., `/login`)       |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL`                | Client | Sign-up page path (e.g., `/sign-up`)     |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL` | Client | Post-login redirect path (e.g., `/home`) |

#### Electron Build (Required for macOS signing)

| Variable                      | Description                                 |
| ----------------------------- | ------------------------------------------- |
| `APPLE_ID`                    | Apple Developer account email               |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for notarization      |
| `APPLE_TEAM_ID`               | Apple Developer Team ID                     |
| `GH_TOKEN`                    | GitHub token for release uploads (optional) |

Store `APPLE_APP_SPECIFIC_PASSWORD` as an `op://vault/item/section/field`
reference in the ignored root `.env.apple.1password`. The desktop packaging
commands (`electron:build:mac`, `electron:build:dir`, and `electron:publish`)
resolve it with `op run`; macOS artifact finalization uses the same launcher.
Keep `APPLE_ID`, `APPLE_TEAM_ID`, and other unmigrated settings in
`apps/desktop/.env`, but remove the migrated password from both that file and the
legacy root `.env`. Install 1Password CLI and enable its desktop integration.

CI and explicit environment credentials keep working without a local vault.
An exported `APPLE_KEYCHAIN_PROFILE` also bypasses password injection. Dashboard builds
and ordinary desktop development do not receive the notarization password.

### Database Setup

This project uses PostgreSQL v17 as the database, managed through Docker Compose for local development.

The Docker Compose service maps **host port `5491`** to the container's default `5432`, so CoreLive does not collide with other local Postgres instances on the standard port.

```bash
# Start the PostgreSQL database
docker compose up -d postgres

# Apply migrations (SQL lives in apps/web/drizzle/, schema in apps/web/src/db/schema.ts)
pnpm db:migrate

# Seed initial data (optional)
pnpm db:seed

# After editing apps/web/src/db/schema.ts, generate the next migration
pnpm db:generate
```

> **Local database built before the move to Drizzle?** It has application tables without a migration ledger. For a disposable local database, run `pnpm db:reset` once to rebuild it from every committed migration; this discards local data. Preserve needed data first. The deployment guard is read-only and never reconstructs a missing ledger automatically.

Set `POSTGRES_PRISMA_URL` in `apps/web/.env` to use the host port:

```
POSTGRES_PRISMA_URL="postgresql://postgres:password@localhost:5491/corelive"
```

#### Database Management

**Schema changes go through migrations only.** Edit `apps/web/src/db/schema.ts`, run `pnpm db:generate`, review and commit the SQL, then `pnpm db:migrate`. Never use `drizzle-kit push` or `pull` here: their live-database introspection cannot see `SkillNode_skillTreeId_id_key` (the index both composite `NodeEdge` foreign keys point at), so they always plan to drop and re-add those keys and then fail halfway through. `apps/web/drizzle.config.ts` also refuses any drizzle-kit command that could connect to a non-local database when the URL comes from the environment or `.env`; only the deploy workflow opts out (`DRIZZLE_ALLOW_REMOTE=1`, honored only on a GitHub Actions runner). Credential flags typed on the command line (`--url`, `--host`, …) make drizzle-kit skip the config, so that gate does not cover them.

**Basic Commands:**

```bash
# Start database
docker compose up -d postgres

# Stop database
docker compose down

# View database logs
docker compose logs postgres

# Access database directly
docker compose exec postgres psql -U postgres -d corelive
```

### Development Server

After setting up the database, run the development server:

```bash
pnpm dev
```

Open [http://localhost:4991](http://localhost:4991) with your browser to see the result.

You can start editing the page by modifying files under `apps/web/src/app/`. The page auto-updates as you edit.

This project loads no web fonts: text renders in the stock shadcn/ui + Tailwind system font stacks (`font-sans` for UI, `font-mono` for data).

### Code quality

Suites that need a real PostgreSQL (`describeIfDb`) are skipped unless `RUN_DB_INTEGRATION_TESTS=1`, which CI sets, so `pnpm test` and `pnpm validate` do not run them. With the local database up (`docker compose up -d postgres`), run `pnpm test:db` to include them before you push.

Run `pnpm validate` before committing. Alongside tests, lint, the build, and type checks, it runs three [Fallow](https://github.com/fallow-rs/fallow) gates:

| Command                 | Checks                                                |
| ----------------------- | ----------------------------------------------------- |
| `pnpm fallow:dead-code` | Unused files, exports, types, and dependency problems |
| `pnpm fallow:dupes`     | Duplicated source code                                |
| `pnpm fallow:health`    | Function complexity and estimated change risk         |

The same three checks run for pull requests and pushes to `main` in `.github/workflows/fallow.yml`, following the setup in [Skills Desktop](https://github.com/laststance/skills-desktop). Fallow is pinned in `package.json`; `.fallowrc.jsonc` uses its installed schema and documents the Electron entry points, generated files, indirect runtime dependencies, and component-catalog exports. Tests remain in the dependency graph, but their repeated fixtures are excluded from duplication checks. Complexity limits are 40 cyclomatic, 40 cognitive, and 120 CRAP, using Fallow's static coverage estimate rather than a machine-local coverage report.

`pnpm lint` does not check Tailwind class names: arbitrary values and non-token classes are not linted. Follow [`DESIGN.md`](DESIGN.md) for tokens; `pnpm theme:check` only compares the generated theme CSS.

### Ngrok

Need ngrok to recive create.user event [webhook](https://clerk.com/docs/webhooks/overview) from Clerk in local.  
like `ngrok http --domain=foo.bar-ngrok.app 4991`

## Desktop Application (Apple Silicon, macOS 13+)

CoreLive bundles LiveEditor and Settings locally under `corelive-editor://`. The sign-in window loads from the Dashboard server. **Open Dashboard in browser** in the menu bar opens `/home` in the default browser.

### Desktop features

- **LiveEditor** — a bundled freeform capture window that saves writing in a device workspace on the Mac, with no account needed; see the [offline LiveEditor guide](docs/offline-liveeditor.md).
- **Login window** — a small fixed-size sign-in shell (`/login-shell`) opened by **Sign in** in Settings ▸ Account; after OAuth sign-in it closes and Settings asks you to **Connect this Mac**. If the sign-in page cannot be reached, Account says so and offers **Try again**.
- **Startup** — opening CoreLive normally shows LiveEditor, which stays writable after sign-out. When a local agent makes its first data request while CoreLive is closed, the app starts in the background. Existing config migration removes retired keys (`window.floating`, the retired `shortcuts.*` toggles, `liveEditor.syncMode` / `lastCategoryId`) from `config.json` and preserves the unused `behavior.startup` values for older builds after a downgrade.
- **Settings** — a bundled native settings window; Account is the last section and holds Sign in, Connect this Mac, Sign out and the Sync details page
- **System tray** — menu-bar access and quick toggles
- **Always-on-top** — keep LiveEditor above other windows (off by default)
- **Hide when switching apps** — put LiveEditor away when you click another app, after saving your writing, and show it again when you return (off by default)
- **Hide dock icon** — run as a menu-bar-only accessory; the choice persists across restarts
- **Global keyboard shortcuts** — optional system-wide hotkeys, including lone-modifier keys (opt-in, off by default). If a single-modifier shortcut such as Right Option stops after an unfinished start, open Settings and select that shortcut again to retry. Startup keeps the crash guard.
- **In-app shortcuts** — while any CoreLive window has focus, `⌘N` opens the LiveEditor panel and `⌘M` minimizes; both release when the app loses focus
- **Deep links** — `corelive://` URLs open the app. For example, `corelive://search?query=reading&filter=completed` opens the Dashboard journal. Search accepts up to 200 characters. Pending tasks live in LiveEditor on the Mac.
- **Chrome extension** — add the page you just read to your finished tasks, from the toolbar or with `⌥⇧K`. Turn on **Chrome extension** in Settings ▸ Application and press **Show Extension Folder**. In Chrome, open `chrome://extensions`, turn on **Developer mode** and drop the folder on the page. This is needed once; app updates bring new versions of the extension. It works offline and starts CoreLive in the background when it is closed.
- **Load recovery** — the app retries failed local editor loads and failed remote login-window loads three times, then offers a native Retry / Close dialog. Network or authentication failures pause synchronization while local writing remains available.
- **Auto-update** — signed, notarized releases update in place. Choose **Download Now** or **Later** when prompted; Settings → Updates shows download progress and offers **Restart to Update** when ready. **Check for Updates** is available in Settings and the app menu.

### Electron Development

```bash
# Start the desktop app and local Dashboard together for sign-in and sync
pnpm electron:dev

# Run the bundled LiveEditor and Settings for offline development.
pnpm electron:build:ts && pnpm electron
```

### Electron Build Commands

| Command                   | Purpose                                      |
| ------------------------- | -------------------------------------------- |
| `pnpm electron:build:mac` | Signed, notarized Apple Silicon DMG and ZIP  |
| `pnpm electron:build:dir` | Unpacked Apple Silicon app for local testing |

```bash
# Local production testing (connects to corelive.app)
pnpm electron:build:dir
# Transfer apps/desktop/dist/mac-arm64/CoreLive.app to the Apple Silicon QA VM.
# Launch and exercise it inside the guest; see docs/headless-development.md.

# Production release
pnpm electron:build:mac
```

The Apple Silicon installer (`CoreLive-<version>-arm64.dmg`) and update archive (`CoreLive-<version>-arm64-mac.zip`) are available in `apps/desktop/dist/`.

For a GitHub release, first commit the new `version` in `apps/desktop/package.json`. Tag that commit with `v` followed by that exact version. For example, package version `1.2.3` uses tag `v1.2.3`. Before publishing, the tag workflow extracts the signed Apple Silicon ZIP and checks the app's architecture, signature, and bundled MCP behavior. [Same-Mac MCP verification](docs/qa/same-mac-mcp.md#release-archive-check)

### Migration verification

See [monorepo QA and deployment ordering](docs/qa/monorepo-2026-10-07.md) for the
monorepo migration, its Headless verification boundaries, and the additive
category-deletion receipt migration.
