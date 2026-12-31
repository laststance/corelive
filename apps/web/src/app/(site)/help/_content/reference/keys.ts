import { MENUS } from './menus'

/** One key, and what it does. */
interface KeyEntry {
  keys: string
  text: string
}

interface KeyGroup {
  title: string
  text?: string
  entries: readonly KeyEntry[]
}

/**
 * Keys that no menu shows. `check-help.ts` compares them with the settings of a new Mac and with
 * the Chrome extension.
 */
export const OWN_KEYS = {
  toggleLiveEditor: '⌥ Space',
  newTask: '⌘N',
  chrome: '⌥⇧K',
} as const

/** All keys of CoreLive. The keys of the menus come from the page of the menus. */
export const KEY_GROUPS: readonly KeyGroup[] = [
  {
    title: 'While you write',
    entries: [
      { keys: '⌘ Enter', text: 'Finishes the line with the caret.' },
      { keys: 'Enter', text: 'Starts a new line.' },
      {
        keys: 'esc',
        text: 'Closes **Details**, a menu or a small window, and goes back to where you were.',
      },
    ],
  },
  {
    title: 'In any app',
    text: 'You can choose other keys in **Settings ▸ Shortcuts & Sound**.',
    entries: [
      {
        keys: OWN_KEYS.toggleLiveEditor,
        text: 'Shows LiveEditor, or hides it. These are the keys of a new Mac.',
      },
    ],
  },
  {
    title: 'In a CoreLive window',
    entries: [
      { keys: OWN_KEYS.newTask, text: 'Opens LiveEditor.' },
      ...MENUS.groups
        // The keys for text are the same in every app and stand below.
        .filter(({ title }) => title !== 'Edit')
        .flatMap(({ entries }) => entries)
        .flatMap(({ keys, text }) => (keys ? [{ keys, text }] : [])),
    ],
  },
  {
    title: 'For text',
    entries: MENUS.groups
      .filter(({ title }) => title === 'Edit')
      .flatMap(({ entries }) => entries)
      .flatMap(({ keys, text }) => (keys ? [{ keys, text }] : [])),
  },
  {
    title: 'In Chrome',
    entries: [
      {
        keys: OWN_KEYS.chrome,
        text: 'Opens the CoreLive extension on the page you read.',
      },
    ],
  },
  {
    title: 'In CoreLive Dashboard',
    entries: [
      {
        keys: '← →',
        text: 'Goes to the week before or after, in the heatmap.',
      },
      { keys: '↑ ↓', text: 'Goes to the day before or after, in the heatmap.' },
      {
        keys: 'Home End',
        text: 'Goes to the first or the last day of the heatmap.',
      },
      { keys: 'Enter', text: 'Opens the day.' },
      {
        keys: 'J K',
        text: 'Goes to the next or the previous day, in an open day.',
      },
    ],
  },
  {
    title: 'In this help',
    entries: [{ keys: '⌘K', text: 'Opens the search.' }],
  },
]
