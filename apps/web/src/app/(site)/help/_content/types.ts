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
 * - a line break: what follows is a quiet line below the text. `settingsHint.ts` adds it.
 */

/** Something to paste, with a button that copies it. */
interface Copyable {
  /** For which program it is, when there are several. */
  label?: string
  /** What it is, as in "Copy the command". */
  what: string
  text: string
}

/** One thing to do. */
export type Step =
  | string
  | {
      text: string
      copy?: readonly Copyable[]
      /** Shows what this step asks for, when the picture of the article does not. */
      picture?: PictureName
    }

/** Something that can go wrong after the steps. */
interface Trouble {
  /** What a person sees then, as a question with marks. */
  sign: string
  /** What helps. */
  text: string
}

/** A part of an article with a title of its own, such as one of several answers. The order does not matter. */
export interface Way {
  /** When this one fits, with marks. */
  title: string
  /** What it has in common with the parts next to it, for the list of all parts. */
  group?: string
  text?: string
  steps?: readonly Step[]
  /** Words on the screen with what they mean. */
  terms?: readonly { name: string; text: string }[]
  /** What a person sees when it worked. */
  worked?: string
  picture?: PictureName
}

/** One article. It answers one question. */
export interface Article {
  slug: string
  /** The question, as a person would ask it. It is the title of the page, and every list shows it. */
  question: string
  /** The answer in one sentence. */
  answer: string
  /** What a person has to know before the first step, such as what gets lost. */
  before?: string
  /** What the steps are for, when the answer alone was already enough for most people. */
  stepsTitle?: string
  /** What to do, in order. The numbers in the picture are the numbers of the steps. */
  steps?: readonly Step[]
  ways?: readonly Way[]
  /** What a person sees when it worked. */
  worked?: string
  /** What can go wrong, the most common one first. */
  stuck?: readonly Trouble[]
  /** What else is good to know, after the steps. */
  notes?: readonly string[]
  picture?: PictureName
  /** Rows of the reference that this article explains in steps, as `page#row`. Each row links back to it. */
  explains?: readonly string[]
  /** Slugs of articles, or `reference/…` with an optional `#anchor`. */
  related: readonly string[]
  /** Other words that people search for. A phrase that belongs to this article alone stands in front, with a comma behind it. */
  words: string
}

/** Articles that belong together. */
export interface Topic {
  title: string
  articles: readonly Article[]
}

/** The pictures in `_pictures`; `pnpm help:pictures` makes them from the real app. */
export type PictureName =
  | 'about-this-mac'
  | 'attention'
  | 'categories'
  | 'category-form'
  | 'chrome'
  | 'chrome-extensions'
  | 'dashboard'
  | 'dashboard-parts'
  | 'delete-account'
  | 'details'
  | 'export'
  | 'file'
  | 'finished-line'
  | 'first-line'
  | 'folder'
  | 'folder-inside'
  | 'folder-of-apps'
  | 'folder-new-mac'
  | 'folder-older-notes'
  | 'live-editor'
  | 'macos-question'
  | 'menu-bar-icon'
  | 'move-to-applications'
  | 'new-category'
  | 'notes'
  | 'notes-form'
  | 'recovery'
  | 'recovery-copies'
  | 'safari-question'
  | 'settings-account'
  | 'settings-agent-states'
  | 'settings-agents'
  | 'settings-appearance'
  | 'settings-application'
  | 'settings-chrome'
  | 'settings-clear'
  | 'settings-daily-lines'
  | 'settings-shortcuts'
  | 'settings-sign-out'
  | 'settings-sync-details'
  | 'sign-in-window'
  | 'settings-sound'
  | 'settings-updates'
  | 'search-lines'
  | 'settings-text'
  | 'settings-window'
  | 'window-options'
  | 'exp'
  | 'two-finished-lines'
  | 'year'

/** One name on a screen, and what it does. */
export interface ReferenceEntry {
  /** What the screen shows. */
  name: string
  text: string
  /** The exact names in the code, when a screen shows no text of its own, only a picture. */
  covers?: readonly string[]
  /** Other names that the same control has in other states. */
  also?: readonly string[]
  /** The number of this part in the picture of the page. */
  mark?: number
  /** What a person can choose. */
  choices?: readonly string[]
  /** `choices` only has the words that ask for a choice, so the page does not show them. */
  isOnlyPrompt?: true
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
export interface ReferenceGroup {
  title: string
  text?: string
  /** Few people look for these, so the page shows them only after a click, or for a word of the filter. */
  isRare?: true
  entries: readonly ReferenceEntry[]
}

/** Every name of one window or of the menus. */
export interface ReferencePage {
  slug: string
  title: string
  /** What the page lists, in one sentence. */
  text: string
  picture?: PictureName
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
  /** What a person can say to the agent. A tool that no longer works has none. */
  ask?: string
  /** The tool changes nothing. The script compares it with the code. */
  onlyReads?: true
  /** What cannot be taken back. */
  careful?: string
}

export interface AgentToolGroup {
  title: string
  text?: string
  /** Few people look for these, so the page shows them only after a click, or for a word of the filter. */
  isRare?: true
  tools: readonly AgentTool[]
}
