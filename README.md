# CoreLive

CoreLive is a done notepad for Mac: write a line, press ⌘ Enter, and it stays with its day.

You need no account and no connection. **Your year** shows the lines you finished on each of the last 365 days.

## Install

You need a Mac with Apple silicon and macOS 13 or later.

1. Download `CoreLive-<version>-arm64.dmg` from the [latest release](https://github.com/laststance/corelive/releases/latest).
2. Open the file. In its window, open CoreLive, and write your first line.
3. When a line is finished, press **Move to Applications** below the note. CoreLive opens again with the same text.

You can also drag CoreLive to **Applications** first. **Start at Login**, updates, the Chrome extension, and AI agents need it there.

Releases are signed and notarized by Apple. CoreLive looks for updates and asks before it installs one.

## Write and finish lines

- `⌘ Enter` finishes the line with the caret. The line stays in the note with a check mark and a strike. `⌘Z`, **Undo** below the note, or a press on the check mark takes it back.
- A row that starts with `- [ ] ` has a box, and a press on it finishes the line. The note and its file keep `- [ ] ` and `- [x] `.
- Words that you correct in a finished line change in **Details** and **Your year** too. The time stays.
- **Details** lists the lines you finished. **Undo** there has no time limit, and **Change category** moves a finished line. The list grows while you scroll. **Your year** has the same buttons for the lines of each day. A search field stands above more than 20 lines.
- The category menu at the top left holds your categories. A category can have categories inside it, on two levels.
- Mark a category **For notes** to write freely. `⌘ Enter` starts a new line there, and Markdown is highlighted.
- **Settings ▸ Daily lines** adds the same lines to a note once a day.
- **Settings ▸ Shortcuts & sound** sets a key that opens LiveEditor from any app.
- **⋯** at the top right shows LiveEditor on all desktops, changes its opacity, and opens Settings and the help.
- **Your year** (`⌘Y`) has one cell for each of the last 365 days, warmer with more finished lines. Choose a day to read its lines with their time and category. It shows the lines of this Mac.

## Open and save files

**File ▸ Open File…** (`⌘O`) opens a text file as a note. **File ▸ Save to File** (`⌘S`) writes the note to its file. The note also stays in CoreLive. When another app has changed the file, CoreLive asks before it writes.

## Add the page you read in Chrome

1. In **Settings ▸ Application**, open **How to add it to Chrome** and press **Show extension folder**.
2. In Chrome, open `chrome://extensions`, and turn on **Developer mode**.
3. Drop the folder on the page.
4. Back in **Settings ▸ Application**, turn on **Chrome extension**.

Press the CoreLive button in the toolbar, or `⌥⇧K`, to add the page to your finished lines.

## Connect an AI agent

An agent on the same Mac can read and change your notes and finished lines through MCP.

1. Open **Settings ▸ AI agents**.
2. Press **Connect** beside Claude Code, Codex, Gemini CLI, Antigravity CLI, or Devin CLI.
3. Start a new session in the agent, and ask: "What did I finish today?"

CoreLive connects an agent with the agent's own command, and **Disconnect** takes the connection away. Both need CoreLive in your Applications folder. CoreLive does not ask before each step of a connected agent.

For any other agent, copy the command below **Another agent** and register it as an MCP server. Agents with a settings file, such as Cursor, use this entry:

```json
{
  "mcpServers": {
    "corelive": {
      "command": "/Applications/CoreLive.app/Contents/Helpers/corelive-mcp",
      "args": []
    }
  }
}
```

## Where your writing is

Your writing is on your Mac, in `~/Library/Application Support/CoreLive/offline/`. To move to a new Mac, copy that whole folder. Time Machine and Migration Assistant copy it too.

[CoreLive Dashboard](https://corelive.app/home) is optional. When you sign in and connect a Mac, your finished lines go to your account with their times, also the earlier ones, and so do the names and colors of your categories. A file that you opened is a category with the name of the file. The text of your notes and files stays on the Mac.

To delete the account and everything in it, open **Settings ▸ Delete account** on the website. The [privacy page](https://corelive.app/privacy) says what CoreLive keeps, where, and who can see it.

## Develop

The repository holds four packages:

| Path                        | What it holds                                                  |
| --------------------------- | -------------------------------------------------------------- |
| `apps/web`                  | corelive.app, with Next.js, oRPC, Drizzle, and Clerk           |
| `apps/desktop`              | CoreLive for Mac, with Electron, and the Chrome extension      |
| `packages/live-editor`      | Shared components, themes, and day helpers                     |
| `packages/desktop-contract` | The types and schemas that the Mac app and the server agree on |

You need [Docker](https://docs.docker.com/get-docker/), [pnpm](https://pnpm.io/), and Node.js 26.12.1, the version that CI uses.

1. Run `pnpm install --frozen-lockfile`.
2. Copy `.env.example` to `apps/web/.env`, and fill in the values.
3. Run `docker compose up -d` to start PostgreSQL on port 5491.
4. Run `pnpm db:migrate`.
5. Run `pnpm dev`, and open `http://localhost:4991`.

`pnpm electron:dev` starts the Mac app together with the web app. `pnpm build:assets && pnpm electron:build:ts && pnpm electron` starts it alone.

Run `pnpm validate` before you commit. It runs the tests, ESLint, the type check, the build, the theme check, and Fallow. Tests that need a real database run with `pnpm test:db`.

### Check a change without touching the desktop

These commands draw the real screens with test data in a headless browser. They need no account.

| Command                                                         | What it draws                                      |
| --------------------------------------------------------------- | -------------------------------------------------- |
| `pnpm qa:offline-editor --fixture all --screenshots <folder>`   | LiveEditor and Details, one picture for each state |
| `pnpm qa:settings`                                              | Settings                                           |
| `pnpm qa:dashboard`                                             | CoreLive Dashboard                                 |
| `pnpm qa:browser open <url>`, then `pnpm qa:browser screenshot` | Any page                                           |

Run `pnpm build:assets && pnpm electron:build:ts` once before the first two. For motion, record with `pnpm qa:browser video-start <file>`, and look at the frames. `pnpm benchmark:offline` measures how long keeping a line takes.

The start page of the website shows pictures of the real app. After a change of LiveEditor or of the Chrome extension, take them again with `pnpm site:pictures`.

`pnpm dmg:picture` draws the picture in the window of the DMG. Run it after a change of the places of the icons in `apps/desktop/electron-builder.json`.

### Release the Mac app

1. Set the version in `apps/desktop/package.json`, and add the changes to `CHANGELOG.md`.
2. Commit to `main`, and wait for the checks.
3. Run `git tag -a v<version> -m "CoreLive v<version>"`, and push the tag.

The `Build and Release Electron App` workflow signs, notarizes, checks, and publishes the app.

`PRODUCT.md` says what CoreLive is for. `DESIGN.md` says how it looks. `AGENTS.md` holds the rules for coding agents.
