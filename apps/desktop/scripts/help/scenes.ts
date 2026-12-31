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
    | 'chrome'
  /** The state of Settings, as `qa-fixture-states.ts` names it. */
  state?: string
  /** Without one, {@link SETTINGS_WIDTH} for Settings and {@link EDITOR_WIDTH} for LiveEditor. */
  width?: number
  height: number
  steps: WindowStep[]
  /** The numbers on the picture, as {@link Scene} has them. */
  marks?: Scene['marks']
}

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

/** What a person does before each picture, and what the numbers on it point at. */
export const PICTURE_SCENES: Readonly<
  Record<Exclude<PictureName, 'menu-bar-icon'>, Picture>
> = {
  'finished-line': {
    window: 'local-only',
    height: 260,
    steps: [
      { type: 'Call the dentist' },
      { press: 'Enter' },
      { type: 'Water the plants' },
      { press: 'Meta+Enter' },
    ],
  },
  'first-line': {
    window: 'local-only',
    height: 260,
    steps: [
      ...finish('Water the plants'),
      { type: 'Call the dentist' },
      { press: 'Enter' },
      { type: 'Plan the weekend' },
    ],
  },
  'live-editor': {
    window: 'local-only',
    height: 260,
    steps: [
      { type: 'Call the dentist' },
      { press: 'Enter' },
      ...finish('Water the plants'),
      { type: 'Plan the weekend' },
      // The message about the finished line goes away, and the button for the next one comes.
      { wait: 5500 },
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
    marks: { 1: 'Details', 2: 'Finished lines', 3: 'Undo' },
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
    marks: { 1: 'Not saved', 2: 'Retry' },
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
    height: 330,
    steps: [],
  },
  dashboard: {
    window: 'dashboard',
    width: 820,
    height: 900,
    // In December, the year in review opens by itself.
    steps: [{ press: 'Escape' }],
  },
  'dashboard-parts': {
    window: 'dashboard',
    width: 820,
    height: 1440,
    steps: [{ press: 'Escape' }],
    marks: { 1: 'Hana', 2: 'Manage categories', 3: 'Search', 4: 'November' },
  },
  'settings-chrome': {
    window: 'settings',
    height: 560,
    steps: [open('Chrome'), { click: 'How to add it to Chrome' }],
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
  },
  'search-lines': {
    window: 'year',
    height: 420,
    steps: [
      { click: 'Details' },
      { fill: 'Search finished lines', with: 'plants' },
      { wait: 800 },
    ],
  },
  'settings-text': {
    window: 'settings',
    height: 460,
    steps: [open('LiveEditor')],
  },
  'window-options': {
    window: 'local-only',
    height: 380,
    steps: [{ type: 'Call the dentist' }, { click: 'Options and help' }],
  },
  'settings-window': {
    window: 'settings',
    height: 560,
    steps: [open('LiveEditor'), { show: 'Window opacity', below: 40 }],
  },
  'settings-clear': {
    window: 'settings',
    height: 340,
    steps: [open('Finished lines'), { click: 'Clear finished lines' }],
    marks: { 1: 'Finished lines', 2: 'Clear finished lines', 3: 'Clear delay' },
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
    marks: { 2: 'AI agents', 4: 'Connect Codex' },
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
    height: 460,
    steps: [open('Updates')],
    marks: { 1: 'Check for updates' },
  },
  'settings-account': {
    window: 'settings',
    state: 'connect-confirm',
    height: 460,
    steps: [],
    marks: { 1: 'Account', 4: 'Connect this Mac' },
  },
  'settings-sign-out': {
    window: 'settings',
    state: 'signout-confirm',
    height: 460,
    steps: [],
    marks: { 1: 'Account' },
  },
}
