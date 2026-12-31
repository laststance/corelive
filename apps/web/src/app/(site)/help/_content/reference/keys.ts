import type { ReferenceGroup } from '../types'

import { MENUS } from './menus'

/** One key, and what it does. */
interface KeyEntry {
  /** Several entries are several keys, and each one works. */
  keys: readonly string[]
  text: string
  /** Other words that the filter and the search find it with. */
  words?: string
}

interface KeyGroup {
  title: string
  text?: string
  /** The folder with the code that listens for these keys, so that `check-help.ts` finds them there. */
  listenedIn?: string
  /** The rows of the menus already have these keys, so the search does not need them twice. */
  isFromMenus?: true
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

/** The keys in one menu; the filter also finds them by the name of the item. */
const keysOfMenu = ({ entries }: ReferenceGroup): KeyEntry[] =>
  entries.flatMap(({ name, keys, text }) =>
    keys ? [{ keys: [keys], text, words: name }] : [],
  )

/** All keys of CoreLive. The keys of the menus come from the page of the menus. */
export const KEY_GROUPS: readonly KeyGroup[] = [
  {
    title: 'While you write',
    listenedIn: 'apps/desktop/renderer/',
    entries: [
      {
        keys: ['⌘ Enter'],
        text: 'Finishes the line you are in, or all lines that you selected.',
        words: 'finish done complete check off',
      },
      {
        keys: ['⌘Z'],
        text: 'Takes back the line you just finished or opened, or what you just typed.',
        words: 'undo',
      },
      {
        keys: ['⇧⌘Z'],
        text: 'Finishes the line again, or brings back what you typed.',
        words: 'redo',
      },
      { keys: ['Enter'], text: 'Starts a new line.' },
      {
        keys: ['⌘F'],
        text: 'Opens **Details**, and searches your finished lines.',
        words: 'find search',
      },
      {
        keys: ['esc'],
        text: 'Closes **Details**, a menu or a small window, and goes back to where you were.',
      },
    ],
  },
  {
    title: 'In any app',
    text: 'You can choose other keys in **Settings ▸ Shortcuts & sound**.',
    entries: [
      {
        keys: [OWN_KEYS.toggleLiveEditor],
        text: 'Shows LiveEditor, or hides it, while CoreLive is open. These are the keys until you choose others.',
      },
    ],
  },
  {
    title: 'In Your year',
    text: 'Click a cell first, or press [[tab]] twice.',
    listenedIn: 'apps/desktop/renderer/year/',
    entries: [
      { keys: ['←', '→'], text: 'Goes to the week before or after.' },
      { keys: ['↑', '↓'], text: 'Goes to the day before or after.' },
      {
        keys: ['page up', 'page down'],
        text: 'Goes four weeks back or forward.',
      },
      { keys: ['Home', 'End'], text: 'Goes to the first day or to today.' },
      { keys: ['Enter', 'Space'], text: 'Goes to the lines of the day.' },
      { keys: ['esc'], text: 'Goes back to the note.' },
    ],
  },
  {
    title: 'In Settings',
    listenedIn: 'apps/desktop/renderer/settings/',
    entries: [
      {
        keys: ['↑', '↓'],
        text: 'Goes to the section above or below, in the list on the left.',
      },
      {
        keys: ['⌘F'],
        text: 'Goes to the search above the list. Type a word of a setting, and press Return.',
        words: 'find search',
      },
    ],
  },
  {
    title: 'While you set a shortcut',
    listenedIn: 'apps/desktop/renderer/settings/',
    text: 'The two buttons are in **Settings ▸ Shortcuts & sound**. Click one first.',
    entries: [
      { keys: ['delete'], text: 'Turns the shortcut off.' },
      { keys: ['esc'], text: 'Keeps the shortcut as it was.' },
    ],
  },
  {
    title: 'In a CoreLive window',
    isFromMenus: true,
    entries: [
      { keys: [OWN_KEYS.newTask], text: 'Opens LiveEditor.' },
      ...MENUS.groups
        // The keys for text are the same in every app and stand below.
        .filter(({ title }) => title !== 'Edit')
        .flatMap(keysOfMenu),
    ],
  },
  {
    title: 'For text',
    isFromMenus: true,
    entries: MENUS.groups
      .filter(({ title }) => title === 'Edit')
      .flatMap(keysOfMenu),
  },
  {
    title: 'In Chrome',
    entries: [
      {
        keys: [OWN_KEYS.chrome],
        text: 'Opens the CoreLive extension on the page you read.',
      },
    ],
  },
  {
    title: 'In CoreLive Dashboard',
    listenedIn: 'apps/web/src/',
    entries: [
      {
        keys: ['←', '→'],
        text: 'Goes to the week before or after in Activity, and to the day before or after in an open day.',
      },
      {
        keys: ['↑', '↓'],
        text: 'Goes to the day before or after, in Activity.',
      },
      {
        keys: ['Home', 'End'],
        text: 'Goes to the first or the last day in Activity.',
      },
      { keys: ['Enter', 'Space'], text: 'Opens the day.' },
      {
        keys: ['J', 'K'],
        text: 'Goes to the next or the previous day, in an open day.',
      },
      { keys: ['esc'], text: 'Closes a form, a list or an open day.' },
      { keys: ['⌘B'], text: 'Hides the list on the left, or shows it again.' },
      {
        keys: ['⌘ Enter'],
        text: 'Adds the checked lines to the skill, in Skill Tree.',
      },
      {
        keys: ['/'],
        text: 'Goes to the search of the journal, on the page Dashboard.',
      },
      { keys: ['?'], text: 'Opens **Help**, with the list of these keys.' },
    ],
  },
  {
    title: 'In this help',
    entries: [{ keys: ['⌘K'], text: 'Opens the search.' }],
  },
]
