/**
 * The shapes of the help.
 *
 * Everything in `_content` is plain data without an import from the website, because
 * `apps/desktop/scripts/check-help.ts` loads it too and compares it with the code of the app.
 * Run `pnpm check:help` after a change.
 *
 * Text uses a small markup:
 * - `**Name**` a name on a screen of CoreLive. The script checks that it exists. `▸` leads to the next one.
 * - `__Name__` a name on a screen of macOS, Chrome or another app.
 * - `“Text”` text that CoreLive shows. The script checks that it exists.
 * - `[[⌘ Enter]]` keys.
 * - `` `text` `` something to type or a path.
 * - `[text](/help/undo)` a link. The script checks that the page exists.
 */

/** One article. It answers one question. */
export interface Article {
  slug: string
  /** A short name for lists of pages. */
  label: string
  /** The question, as a person would ask it. It is the title of the page. */
  question: string
  /** The answer in one sentence. */
  answer: string
  /** What to do, in order. */
  steps?: readonly string[]
  /** What there is to choose or to look at, when the order does not matter. */
  points?: readonly string[]
  /** What else a person should know, after the steps. */
  notes?: readonly string[]
  /** Something to copy, such as a command. */
  code?: readonly { label: string; text: string }[]
  picture?: PictureName
  /** Slugs of articles, or `reference/…` with an optional `#anchor`. */
  related: readonly string[]
  /** Other words that people search for. */
  words?: string
}

/** Articles that belong together. */
export interface Topic {
  title: string
  articles: readonly Article[]
}

/** The pictures in `_pictures`; `pnpm help:pictures` makes them from the real app. */
export type PictureName =
  | 'attention'
  | 'categories'
  | 'details'
  | 'finished-line'
  | 'first-line'
  | 'notes'
  | 'recovery'
  | 'settings-account'
  | 'settings-appearance'
  | 'settings-application'
  | 'settings-daily-lines'
  | 'settings-shortcuts'
  | 'settings-updates'

/** One name on a screen, and what it does. */
export interface ReferenceEntry {
  /** What the screen shows. */
  name: string
  text: string
  /** The exact names in the code, when a screen shows no text of its own, only a picture. */
  covers?: readonly string[]
  /** Other names that the same control has in other states. */
  also?: readonly string[]
  /** What a person can choose. */
  choices?: readonly string[]
  /** The value on a new Mac. */
  starts?: string
  /** Keys as a Mac writes them, for example `⇧⌘S`. */
  keys?: string
  /** Other words that people search for. */
  words?: string
  /** Expressions of names that come from the person's own data, such as a category. */
  fromData?: readonly string[]
}

/** Entries that stand together on the screen. */
interface ReferenceGroup {
  title: string
  text?: string
  entries: readonly ReferenceEntry[]
}

/** Every name of one window or of the menus. */
export interface ReferencePage {
  slug: string
  title: string
  /** What the page lists, in one sentence. */
  text: string
  /** How to call one entry of the page, for the count at the top. */
  unit: readonly [one: string, many: string]
  groups: readonly ReferenceGroup[]
}

/** One tool that an AI agent can use. */
export interface AgentTool {
  /** The name that the agent sees. */
  name: string
  /** What it does, in a few words. */
  title: string
  text: string
  /** What a person can say to the agent. */
  ask: string
  /** The tool changes nothing. The script compares it with the code. */
  onlyReads?: true
}

export interface AgentToolGroup {
  title: string
  text?: string
  tools: readonly AgentTool[]
}
