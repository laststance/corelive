# CoreLive

CoreLive is the done notepad for Mac: press ⌘ Enter, and the line stays in your note and in your year, without an account.

CoreLive is in alpha: it changes often, and a new version can work differently. Your notes stay in a file on your Mac. [What Alpha means](https://www.corelive.app/help/alpha), and how to keep a copy.

You need no account and no connection. **Your year** shows the lines you finished on each of the last 365 days.

## Install

You need a Mac with Apple silicon and macOS 13 or later.

1. Download `CoreLive-<version>-arm64.dmg` from the [latest release](https://github.com/laststance/corelive/releases/latest).
2. Open the file. In its window, open CoreLive, and write your first line.
3. When a line is finished, press **Move to Applications** below the note. CoreLive opens again with the same text.

You can also drag CoreLive to **Applications** first. **Start at Login**, updates, the Chrome extension, and AI agents need it there.

Releases are signed and notarized by Apple. CoreLive looks for updates and asks before it downloads one.

## Help

[www.corelive.app/help](https://www.corelive.app/help) explains everything, from the first line to every setting, menu item, and key. In CoreLive, choose **Help ▸ Documentation**.

- [Finish a line](https://www.corelive.app/help/finish-a-line), and [bring it back](https://www.corelive.app/help/undo)
- [See your year](https://www.corelive.app/help/your-year)
- [Open and save text files](https://www.corelive.app/help/files)
- [Add a page from Chrome](https://www.corelive.app/help/chrome)
- [Connect an AI agent](https://www.corelive.app/help/ai-agents), and [what it can do](https://www.corelive.app/help/reference/agent-tools)
- [Where your writing is](https://www.corelive.app/help/where-is-my-writing), and [what goes to an account](https://www.corelive.app/help/account)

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

Run `pnpm validate` before you commit. It runs the tests, ESLint, the type check, the build, sherif, Fallow, and the checks of the theme, the help, the comments and the workspace. Tests that need a real database run with `pnpm test:db`.

`pnpm check:help` compares the help in `apps/web/src/app/(site)/help/_content` with the app. It fails when a setting, menu item, button, key, or agent tool has no help, or when the help names one that is gone. After a change of LiveEditor or Settings, `pnpm build:assets && pnpm electron:build:ts && pnpm help:pictures` makes the pictures of the help again.

`pnpm check:comments` reads the comments in the code and the documents. It fails for a file that the repository does not have, and for a label of a plan, because nobody can look it up.

### Check a change without touching the desktop

These commands draw the real screens with test data in a headless browser. They need no account.

| Command                                                         | What it draws                                      |
| --------------------------------------------------------------- | -------------------------------------------------- |
| `pnpm qa:offline-editor --fixture all --screenshots <folder>`   | LiveEditor and Details, one picture for each state |
| `pnpm qa:settings`                                              | Settings                                           |
| `pnpm qa:dashboard`                                             | CoreLive Dashboard                                 |
| `pnpm qa:browser open <url>`, then `pnpm qa:browser screenshot` | Any page                                           |

`pnpm qa:widths <address>` opens every public page of a running website in Chromium and in WebKit, the engine of Safari, and fails when one is wider than its window. Run `pnpm exec playwright-core install chromium webkit` once before it.

Run `pnpm build:assets && pnpm electron:build:ts` once before the first two. For motion, record with `pnpm qa:browser video-start <file>`, and look at the frames. `pnpm benchmark:offline` measures how long keeping a line takes.

The start page of the website shows pictures of the real app. After a change of LiveEditor or of the Chrome extension, take them again with `pnpm site:pictures`. The pictures of the Chrome Web Store come from `pnpm store:pictures`, and its texts stand in `apps/desktop/chrome-extension/store/listing.md`. How a new version of the extension gets there stands in `.github/workflows/release-chrome-extension.yml`.

`pnpm dmg:picture` draws the picture in the window of the DMG. Run it after a change of the places of the icons in `apps/desktop/electron-builder.json`.

### Use the website as a person does

`pnpm test:e2e:web` builds the website, starts it with an empty database, and uses its pages in Chromium and in WebKit, the engine of Safari. Nothing appears on the screen. CI runs it on every pull request, on Linux. Before the first run:

```sh
docker compose up -d
pnpm exec playwright-core install chromium webkit
```

To run one test, name a part of its title: `pnpm test:e2e:web -t "23:59"`. To run one engine, add `--project chromium`.

The project `mac` follows a finished line from the real Mac app to the website and back: with one Mac, with two, and without a connection. It uses the hidden app of the tests below, and builds it first when the code is newer. `corelive.app` is the website of the tests there.

Each test has an account of its own. No other service gets a request: `apps/web/e2e/server/internet.ts` plays Clerk, which signs people in, and GitHub, which has the releases. Each run makes a database for itself and deletes it afterwards. The tests refuse to start on any other one. One run at a time fits into a checkout, because it writes `.next` like `pnpm build`.

A failure prints what the test expected and what it saw. `apps/web/e2e/failures` then has the log of the website and a picture of each page, in a folder with the title of the test. What belongs to the Mac app is in `apps/desktop/e2e/failures`. In CI, the artifact `e2e-failures-website` of the run has those of the website, and `e2e-failures` those of the project `mac`.

### Use the Mac app as a person does

`pnpm test:e2e:mac` starts the built CoreLive with an empty home folder, presses keys, and reads what the windows, the files and the menu show. It builds the app first when the code is newer. Nothing appears on the screen, and your own CoreLive and its notes stay untouched.

CI runs it, and the project `mac`, for the tag of a release, before anything is published. No pull request waits for it, because GitHub gives us only 5 Macs at a time. So run it here before you merge a change of the Mac app. To run it in CI for a branch, start the workflow `E2E` by hand.

To run one test, name a part of its title: `pnpm test:e2e:mac -t "quit right after typing"`.

A failure prints what the test expected and what it saw. `apps/desktop/e2e/failures` then has a picture of each window and the log of the app, in a folder with the title of the test. In CI, they are in the artifact `e2e-failures` of the run.

When a version changes what CoreLive saves, run `pnpm --filter @corelive/desktop e2e:older-version <version>` after its release. It lets the published app write some notes, and keeps the files for the test of an update.

To see whether a test of the Mac app or of the website fails by chance, start the workflow `E2E` by hand with `runs` set to 20.

### Look for a way to lose a word

`pnpm test:never-lose` makes up what a person does on one Mac, on two Macs and on the website: writing, finishing, Undo, categories, and syncs that break off. It uses the real files, the real sync and a PostgreSQL. After each step it looks whether every word is still there. CI runs 250 such sequences on every pull request.

A failure prints the shortest way to the fault, step by step, and the seed that repeats it: `NEVER_LOSE_SEED=7 pnpm test:never-lose`. `apps/web/src/test/twoMacs/neverLose/knownFaults.ts` has the faults that are not repaired yet. When one is repaired, its test fails until the entry moves to the cases that have to stay right. A change in how the sequences are made gives every seed another meaning, so keep the steps and not the seed.

For more sequences, start the workflow `Never lose writing` by hand.

### Watch the way to main

`node scripts/ci-watch.mjs` asks GitHub and names each problem: a check that failed or never came, a conflict, a green pull request that nobody merges, a red `main`, runs that wait for a runner, and a rule of `main` that asks for less than it should. It says nothing when all is well. Whoever changes the rule changes `REQUIRED` in this file too.

With `--loop` it names each new problem once, every 2 minutes. With `--hook` it is a Stop hook of Claude Code, which then cannot end a turn while there is a problem that it has not read, or while nothing runs the loop. In `.claude/settings.local.json`:

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/scripts/ci-watch.mjs\" --hook"
          }
        ]
      }
    ]
  }
}
```

### Release the Mac app

1. Set the version in `apps/desktop/package.json`, and add the changes to `CHANGELOG.md`.
2. Open a pull request with both, and merge it when its checks have passed. `main` takes no direct push.
3. Build that commit, start it in a macOS virtual machine, and use what has changed, and each section of Settings, with real mouse events: `CGEvent.post(tap: .cghidEventTap)`. A click of Playwright or of the accessibility API goes past macOS, so it also works on a control where a person only moves the window. `cua do click` can hit the window behind, and then a control that works looks broken.
4. Run `git tag -a v<version> -m "CoreLive v<version>"`, and push the tag.

The `Build and Release Electron App` workflow runs only for a tag. It signs, notarizes, checks, and publishes the app.

`PRODUCT.md` says what CoreLive is for. `DESIGN.md` says how it looks. `AGENTS.md` holds the rules for coding agents.
