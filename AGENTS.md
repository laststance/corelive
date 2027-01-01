# Rules for coding agents

`PRODUCT.md` holds the goal and the limits of the product. Read `DESIGN.md` before you change anything visible. `README.md` has the commands.

## Finish what you find

Resolve every TODO that you find in the current pull request, also when it is outside the original task. Do not move it to a list, a memory, or an issue. A review comment that calls it out of scope is no reason to postpone it.

## Leave the owner's Mac alone

- Never move the mouse, type, change the front app, or change the browser focus of the host Mac.
- Never sign in through the owner's browser, import its cookies, open a `corelive://` address on the host, or touch the installed CoreLive.
- Check web pages, LiveEditor, and Settings in the headless browser with the commands in `README.md`.
- Check the menu, the tray, the Dock, and global shortcuts in a separate test Mac or a virtual machine. When none is free, run the app on the host without any visible window.
- While the owner works, use only the semantic accessibility actions of `agent-desktop` on an isolated instance with its own `--user-data-dir`.
- After every development run of Electron on the host, make sure that `corelive://` still opens `com.corelive.app`.
- Do not add an end-to-end suite for sign-in.

## Check before you ship

- Run `pnpm validate` and the focused tests of the changed paths. Then use the change yourself. Merge or deploy only after both.
- Call this QA. Never call it a smoke test.
- For motion, record a video and look at its frames.
- Never skip a hook, delete a test, or loosen a test to get a pass. A warning from ESLint blocks the commit.
- Attach screenshots of changed screens to the pull request, and a video when something moves. Use `--attach` of the GitHub CLI.

## Write code

- Code, comments, and documents in this repository are in English.
- Use the pnpm version in `package.json` and the Node.js version in `.github/actions/prepare/action.yml`.
- Look up a library in Context7 before you use it. Read the guide in `node_modules/next/dist/docs/` before you change Next.js code.
- Search for an existing component, hook, or type before you add one.
- Use `unknown`, never `any`.
- Document a reusable function with its purpose, its callers, its failures, and an example. Refer to symbols with `{@link Symbol}`.
- A comment says the reason itself. It may name an Issue, but never a point of a plan or a review, because nobody can look that up. `pnpm check:comments` finds most of them, and every file name that does not exist.
- Name a test by the behavior that breaks. Write the expected value in full. Use Arrange, Act, and Assert. Use `toBeVisible()` for things on the screen.

## Accounts and secrets

- Use the GitHub account `ryota-murakami` for `laststance/corelive`. Pass `--scope laststance` to every Vercel command.
- Never commit `CLAUDE.md`, an `.env` file, or a credential, and never show one in a QA file. `AGENTS.md` stays a regular, tracked file and never becomes a link to `CLAUDE.md`.
