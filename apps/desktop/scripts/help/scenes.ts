/**
 * The scenes of the pictures in the help: which window, what a person does in it, and which numbers
 * go on it.
 *
 * `help-pictures.ts` makes the pictures from them. `check-help.ts` compares the numbers with the
 * steps of the article, or the rows of the page, that shows the picture.
 *
 * @module scenes
 */
import type { PictureName } from '../../../web/src/app/(site)/help/_content/types'

import { drawAboutThisMac, drawFolder, drawQuestion } from './drawings'
import type { Scene, WindowStep } from './drawPicture'

/** Narrow enough for a page of the help, and wide enough for the list of sections on the left. */
export const SETTINGS_WIDTH = 540
/** The width of LiveEditor on a new Mac. */
export const EDITOR_WIDTH = 480

/** How a picture of the help comes about. */
export interface Picture {
  /** The fixture that `qa:offline-editor` or `qa:settings` offers. */
  window:
    | 'local-only'
    | 'year'
    | 'recovery'
    | 'outside-applications'
    | 'settings'
    | 'dashboard'
    | 'exp'
    /** The Settings of CoreLive Dashboard. */
    | 'appearance'
    | 'sign-in-window'
    | 'chrome'
    /** Chrome's own page with all extensions. */
    | 'chrome-extensions'
    /** A window of another program, from `drawings.ts`. */
    | { drawing: string }
  /** The state of Settings, as `qa-fixture-states.ts` names it. */
  state?: string
  /** Without one, {@link SETTINGS_WIDTH} for Settings and {@link EDITOR_WIDTH} for LiveEditor. */
  width?: number
  height: number
  steps: WindowStep[]
  /** The numbers on the picture, as {@link Scene} has them. */
  marks?: Scene['marks']
}

/** LiveEditor has saved by then, and the line below the note says so. */
const SAVED_MS = 800

/** Opens a section with the list on the left. */
const open = (section: string): WindowStep => ({ click: section })

const finish = (line: string): WindowStep[] => [
  { type: line },
  { press: 'Meta+Enter' },
  { press: 'End' },
  { press: 'Enter' },
]

/** The menu closes afterwards, and the note of the new category is open. */
const makeCategory = (name: string): WindowStep[] => [
  { click: 'Writing category' },
  { click: 'New category…' },
  { fill: 'Name', with: name },
  { click: 'Create' },
]

/** The question and the buttons of macOS, word for word from its own files. */
const MACOS_QUESTION =
  '“CoreLive” is an app downloaded from the Internet. Are you sure you want to open it?'

/** The folder of CoreLive with some of the other things in it, in the order of Finder. */
const folderWith = (...meant: string[]): { drawing: string } => ({
  drawing: drawFolder(
    'CoreLive',
    [
      { name: 'Cache' },
      { name: 'config.json', isFile: true as const },
      ...meant.map((name) => ({ name, isMeant: true as const })),
      { name: 'Preferences', isFile: true as const },
    ].sort((one, other) => one.name.localeCompare(other.name, 'en')),
  ),
})
const FOLDER_WIDTH = 340
const QUESTION_WIDTH = 340

/** What a person does before each picture, and what the numbers on it point at. */
export const PICTURE_SCENES: Readonly<
  Record<Exclude<PictureName, 'menu-bar-icon'>, Picture>
> = {
  'finished-line': {
    window: 'local-only',
    height: 260,
    steps: [
      ...finish('Call the dentist'),
      { type: 'Water the plants' },
      { wait: SAVED_MS },
    ],
    marks: { 1: 'line:Water the plants', 2: 'Finish the line' },
  },
  'first-line': {
    window: 'local-only',
    height: 260,
    steps: [
      ...finish('Water the plants'),
      { type: 'Call the dentist' },
      { wait: SAVED_MS },
    ],
    marks: {
      2: 'line:Water the plants',
      3: 'Finish the line',
    },
  },
  'live-editor': {
    window: 'local-only',
    height: 260,
    steps: [
      { type: 'Call the dentist' },
      { press: 'Enter' },
      ...finish('Water the plants'),
      { type: 'Plan the weekend' },
      { wait: SAVED_MS },
    ],
    marks: {
      1: 'Writing category',
      2: 'Details',
      3: 'Your year',
      4: 'Options and help',
      5: 'Close LiveEditor',
      6: 'Write one thing',
      7: 'Finish the line',
    },
  },
  'move-to-applications': {
    window: 'outside-applications',
    height: 260,
    steps: [
      // The note of the fixture has lines already.
      { click: 'Write one thing' },
      { press: 'Meta+a' },
      { press: 'Backspace' },
      ...finish('Water the plants'),
      { type: 'Call the dentist' },
    ],
    marks: { 5: 'Move to Applications' },
  },
  year: {
    window: 'year',
    height: 690,
    // A window that a person opened with the mouse shows no ring around the title.
    steps: [{ blur: true }],
    marks: { 1: 'Your year', 2: 'December', 3: 'Back to note' },
  },
  details: {
    window: 'local-only',
    height: 400,
    steps: [
      ...finish('Water the plants'),
      ...finish('Call the dentist'),
      { type: 'Plan the weekend' },
      { click: 'Details' },
    ],
    marks: { 1: 'Details', 2: 'text:Call the dentist', 3: 'Undo' },
  },
  'two-finished-lines': {
    window: 'local-only',
    height: 400,
    steps: [
      ...makeCategory('Garden'),
      { click: 'Write one thing' },
      ...finish('Water the plants'),
      ...finish('Call the dentist'),
      { click: 'Details' },
    ],
    marks: { 1: 'Details', 2: 'Change category' },
  },
  export: {
    window: 'local-only',
    height: 340,
    steps: [
      ...finish('Water the plants'),
      { type: 'Plan the weekend' },
      { click: 'Details' },
      { show: 'Export writing', below: 100 },
    ],
    marks: { 1: 'Details', 2: 'Export writing' },
  },
  categories: {
    window: 'local-only',
    height: 420,
    steps: [
      ...makeCategory('Work'),
      ...makeCategory('Reading'),
      ...makeCategory('Garden'),
      { click: 'Writing category' },
    ],
    marks: { 1: 'Writing category', 2: 'New category…' },
  },
  'new-category': {
    window: 'local-only',
    height: 520,
    steps: [
      { click: 'Writing category' },
      { click: 'New category…' },
      { fill: 'Name', with: 'Garden' },
    ],
    marks: { 3: 'Create' },
  },
  notes: {
    window: 'local-only',
    height: 300,
    steps: [
      { click: 'Writing category' },
      { click: 'New category…' },
      { fill: 'Name', with: 'Ideas' },
      { choose: 'For notes' },
      { click: 'Create' },
      { click: 'Write one thing' },
      { type: '# Trip in spring' },
      { press: 'Enter' },
      { type: 'Two days by train, **no car**.' },
      { press: 'Enter' },
      { press: 'Enter' },
      { type: 'Look at [the map](https://example.com).' },
    ],
  },
  'category-form': {
    window: 'local-only',
    height: 640,
    steps: [
      { click: 'Writing category' },
      { click: 'New category…' },
      { fill: 'Name', with: 'Recipes' },
      { choose: 'For notes' },
      { click: 'Create' },
      { click: 'Writing category' },
      { click: 'Manage categories…' },
      { clickLast: 'Recipes' },
    ],
    marks: { 1: 'Writing category', 2: 'For notes', 3: 'Save' },
  },
  'notes-form': {
    window: 'local-only',
    height: 520,
    steps: [
      { click: 'Writing category' },
      { click: 'New category…' },
      { fill: 'Name', with: 'Ideas' },
      { choose: 'For notes' },
    ],
    marks: { 1: 'Writing category', 2: 'For notes', 3: 'Create' },
  },
  file: {
    window: 'local-only',
    height: 280,
    steps: [
      {
        control: {
          openFile: { name: 'Packing.md', text: '# Packing\n\n- Boots\n- Map' },
        },
      },
      { click: 'Write one thing' },
      { press: 'Meta+ArrowDown' },
      { press: 'Enter' },
      { type: '- Rain jacket' },
    ],
    marks: { 2: 'line:Rain jacket', 3: 'text:Saved on this Mac' },
  },
  attention: {
    window: 'local-only',
    height: 380,
    steps: [
      { type: 'Water the plants' },
      { control: { fail: true } },
      { type: ' tonight' },
      { click: 'Not saved' },
    ],
    // The step speaks about both buttons, and only the last one has a free way to its number.
    marks: { 1: 'Not saved', 2: 'Retry', 3: 'Copy unsaved categories' },
  },
  recovery: {
    window: 'recovery',
    height: 300,
    steps: [],
    marks: { 1: 'Retry', 2: 'Export files', 3: 'Preview recovery copy' },
  },
  'recovery-copies': {
    window: 'local-only',
    height: 500,
    steps: [
      {
        control: {
          openFile: { name: 'Packing.md', text: 'Boots\nMap' },
        },
      },
      { click: 'Write one thing' },
      { press: 'Meta+ArrowDown' },
      { press: 'Enter' },
      { type: 'Rain jacket' },
      { wait: 800 },
      // Another app changed the file, and the person takes its text.
      { control: { loadFile: 'Boots\nMap' } },
      { click: 'Details' },
    ],
    marks: { 1: 'Details', 2: 'Restore writing' },
  },
  chrome: {
    window: 'chrome',
    width: 340,
    height: 380,
    steps: [],
  },
  dashboard: {
    window: 'dashboard',
    width: 820,
    height: 900,
    // In December, the year in review opens by itself.
    steps: [{ press: 'Escape' }],
    marks: { 3: 'December' },
  },
  'dashboard-parts': {
    window: 'dashboard',
    width: 820,
    height: 900,
    steps: [{ press: 'Escape' }],
    marks: { 1: 'Hana', 2: 'Manage categories', 3: 'Search', 4: 'November' },
  },
  exp: {
    window: 'exp',
    width: 1000,
    height: 620,
    steps: [],
    marks: { 1: 'EXP+', 2: 'Work' },
  },
  'chrome-extensions': {
    window: 'chrome-extensions',
    width: 760,
    height: 430,
    steps: [{ click: 'Developer mode' }, { blur: true }],
    marks: { 5: 'Developer mode', 6: 'CoreLive' },
  },
  'safari-question': {
    window: {
      drawing: drawQuestion(
        'Do you want to allow downloads on “corelive.app”?',
        ['Cancel', 'Allow'],
      ),
    },
    width: QUESTION_WIDTH,
    height: 118,
    steps: [],
  },
  'macos-question': {
    window: { drawing: drawQuestion(MACOS_QUESTION, ['Cancel', 'Open'], true) },
    width: QUESTION_WIDTH,
    height: 142,
    steps: [],
  },
  folder: {
    window: folderWith('offline'),
    width: FOLDER_WIDTH,
    height: 190,
    steps: [],
    marks: { 3: 'offline' },
  },
  'folder-inside': {
    window: {
      drawing: drawFolder('offline', [
        { name: 'registry' },
        { name: 'workspaces', isMeant: true },
      ]),
    },
    width: FOLDER_WIDTH,
    height: 134,
    steps: [],
  },
  'folder-of-apps': {
    window: {
      drawing: drawFolder('Application Support', [
        { name: 'AddressBook' },
        { name: 'CoreLive', isMeant: true },
        { name: 'Dock' },
      ]),
    },
    width: FOLDER_WIDTH,
    height: 162,
    steps: [],
    marks: { 2: 'CoreLive' },
  },
  'about-this-mac': {
    window: {
      drawing: drawAboutThisMac([
        ['Chip', 'Apple M3'],
        ['Memory', '16 GB'],
        ['macOS', 'Sequoia 15.5'],
      ]),
    },
    width: FOLDER_WIDTH,
    height: 170,
    steps: [],
    marks: { 2: 'Chip', 3: 'macOS' },
  },
  'delete-account': {
    window: 'appearance',
    width: 820,
    height: 620,
    steps: [{ show: 'Delete account', below: 300 }],
    marks: { 2: 'Download as text', 3: 'Delete account' },
  },
  'sign-in-window': {
    window: 'sign-in-window',
    width: 300,
    height: 400,
    steps: [{ blur: true }],
    marks: { 2: 'Continue in your browser' },
  },
  'folder-older-notes': {
    window: folderWith('newest notes', 'offline'),
    width: FOLDER_WIDTH,
    height: 226,
    steps: [],
    marks: { 3: 'newest notes', 4: 'offline' },
  },
  'folder-new-mac': {
    window: folderWith('notes of this Mac', 'offline'),
    width: FOLDER_WIDTH,
    height: 226,
    steps: [],
    marks: { 3: 'notes of this Mac', 4: 'offline' },
  },
  'settings-chrome': {
    window: 'settings',
    height: 560,
    steps: [
      open('Connections'),
      { click: 'How to add it to Chrome' },
      { show: 'Show extension folder', below: 220 },
    ],
    marks: {
      2: 'How to add it to Chrome',
      3: 'Show extension folder',
      7: 'Chrome extension',
    },
  },
  'settings-application': {
    window: 'settings',
    height: 340,
    steps: [],
    marks: { 1: 'General', 2: 'Show in Dock', 3: 'Show in menu bar' },
  },
  'search-lines': {
    window: 'year',
    height: 420,
    steps: [
      { click: 'Details' },
      { fill: 'Search finished lines', with: 'plants' },
      { wait: 800 },
    ],
    marks: { 1: 'Details', 2: 'Search finished lines' },
  },
  'settings-text': {
    window: 'settings',
    height: 460,
    steps: [open('Appearance'), { show: 'Font size', below: 120 }],
    marks: {
      1: 'Appearance',
      2: 'title:Font',
      3: 'title:Font size',
      4: 'title:Text color',
    },
  },
  'window-options': {
    window: 'local-only',
    height: 380,
    steps: [{ type: 'Call the dentist' }, { click: 'Options and help' }],
    marks: { 1: 'Options and help', 2: 'Show on all desktops' },
  },
  'settings-window': {
    window: 'settings',
    height: 560,
    steps: [open('LiveEditor')],
    marks: { 1: 'LiveEditor', 2: 'Keep on top' },
  },
  'settings-clear': {
    window: 'settings',
    height: 420,
    steps: [
      open('LiveEditor'),
      { click: 'Clear finished lines' },
      { show: 'Clear delay', below: 200 },
    ],
    marks: {
      1: 'LiveEditor',
      2: 'Clear finished lines',
      3: 'title:Clear delay',
    },
  },
  'settings-daily-lines': {
    window: 'settings',
    height: 460,
    steps: [
      open('Daily lines'),
      { fill: 'Daily lines', with: 'Stretch for ten minutes\nRead one page' },
      { blur: true },
    ],
    marks: {
      1: 'section:Daily lines',
      2: 'field:Daily lines',
      3: 'Add to',
      4: 'Save',
    },
  },
  'settings-agents': {
    window: 'settings',
    // The fixture opens this section by itself.
    state: 'agents-found',
    height: 460,
    steps: [],
    marks: { 2: 'Connections', 4: 'Connect Codex' },
  },
  'settings-agent-states': {
    window: 'settings',
    state: 'agents',
    height: 600,
    steps: [],
  },
  'settings-appearance': {
    window: 'settings',
    height: 460,
    steps: [open('Appearance')],
    marks: { 1: 'Appearance', 2: 'Palette', 3: 'Mode' },
  },
  'settings-shortcuts': {
    window: 'settings',
    height: 340,
    steps: [open('Shortcuts & sound')],
    marks: { 1: 'Shortcuts & sound', 2: 'Shortcut' },
  },
  'settings-sound': {
    window: 'settings',
    height: 600,
    steps: [open('Shortcuts & sound')],
    marks: { 1: 'Shortcuts & sound', 2: 'Sound when LiveEditor opens' },
  },
  'settings-updates': {
    window: 'settings',
    height: 450,
    steps: [open('General')],
    marks: { 1: 'Check for updates' },
  },
  'settings-account': {
    window: 'settings',
    state: 'connect-confirm',
    height: 460,
    steps: [],
    marks: { 1: 'Account', 4: 'Connect this Mac' },
  },
  'settings-sync-details': {
    window: 'settings',
    state: 'sync-details-rows',
    // The rows below are for tests: a real Mac shows them among the changes that are done.
    height: 446,
    steps: [{ blur: true }],
  },
  'settings-sign-out': {
    window: 'settings',
    state: 'signout-confirm',
    height: 460,
    steps: [],
    marks: { 1: 'Account', 2: 'Sign out' },
  },
}
