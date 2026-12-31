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

/** The width of the Settings window on a new Mac. */
export const SETTINGS_WIDTH = 360
/** As narrow as LiveEditor can be with all buttons in one row. A new Mac opens it at 480. */
export const EDITOR_WIDTH = 460

/** How a picture of the help comes about. */
export interface Picture {
  /** The fixture that `qa:offline-editor` or `qa:settings` offers. */
  window:
    'local-only' | 'year' | 'recovery' | 'settings' | 'dashboard' | 'chrome'
  /** The state of Settings, as `qa-fixture-states.ts` names it. */
  state?: string
  /** Without one, {@link SETTINGS_WIDTH} for Settings and {@link EDITOR_WIDTH} for LiveEditor. */
  width?: number
  height: number
  steps: WindowStep[]
  /** The numbers on the picture, as {@link Scene} has them. */
  marks?: Scene['marks']
}

/** The menu at the top of Settings, by its name for screen readers. */
const SECTION = 'Current settings section'

const finish = (line: string): WindowStep[] => [
  { type: line },
  { press: 'Meta+Enter' },
  { press: 'End' },
  { press: 'Enter' },
]

/** The menu stays open afterwards, with the new category in its list. */
const makeCategory = (name: string): WindowStep[] => [
  { click: 'Create category…' },
  { fill: 'Name', with: name },
  { click: 'Create' },
]

/** What a person does before each picture, and what the numbers on it point at. */
export const PICTURE_SCENES: Readonly<
  Record<Exclude<PictureName, 'menu-bar-icon'>, Picture>
> = {
  'finished-line': {
    window: 'local-only',
    height: 300,
    steps: [
      ...finish('Water the plants'),
      { type: 'Call the dentist' },
      { press: 'Enter' },
      { type: 'Plan the weekend' },
    ],
  },
  'first-line': {
    window: 'local-only',
    // The width of LiveEditor on a new Mac.
    width: 480,
    height: 300,
    steps: [
      ...finish('Water the plants'),
      { type: 'Call the dentist' },
      { press: 'Enter' },
      { type: 'Plan the weekend' },
    ],
  },
  'live-editor': {
    window: 'local-only',
    width: 480,
    height: 300,
    steps: [
      { type: 'Call the dentist' },
      { press: 'Enter' },
      ...finish('Water the plants'),
      { type: 'Plan the weekend' },
    ],
    marks: {
      1: 'Details',
      2: 'Your year',
      3: 'Undo last completion',
      4: 'Follow Spaces',
      5: 'Close LiveEditor',
      6: 'Writing category',
      7: 'Opacity',
      8: 'Write one thing',
    },
  },
  year: {
    window: 'year',
    width: 480,
    height: 690,
    // A window that a person opened with the mouse shows no ring around the title.
    steps: [{ blur: true }],
  },
  details: {
    window: 'local-only',
    height: 420,
    steps: [
      ...finish('Water the plants'),
      ...finish('Call the dentist'),
      { type: 'Plan the weekend' },
      { click: 'Details' },
      { show: 'Recent completions', below: 12 },
    ],
    marks: { 1: 'Details', 2: 'Recent completions', 3: 'Undo' },
  },
  'two-finished-lines': {
    window: 'local-only',
    height: 420,
    steps: [
      ...finish('Water the plants'),
      ...finish('Call the dentist'),
      { type: 'Plan the weekend' },
      { click: 'Details' },
      { show: 'Recent completions', below: 12 },
    ],
  },
  export: {
    window: 'local-only',
    height: 380,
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
    height: 520,
    steps: [
      { click: 'Writing category' },
      ...makeCategory('Work'),
      ...makeCategory('Reading'),
      ...makeCategory('Garden'),
    ],
    marks: { 1: 'Writing category', 2: 'Create category…' },
  },
  notes: {
    window: 'local-only',
    height: 340,
    steps: [
      { click: 'Writing category' },
      { click: 'Create category…' },
      { fill: 'Name', with: 'Ideas' },
      { choose: 'For notes' },
      { click: 'Create' },
      { press: 'Escape' },
      { click: 'Write one thing' },
      { type: '# Trip in spring' },
      { press: 'Enter' },
      { type: 'Two days by train, **no car**.' },
      { press: 'Enter' },
      { press: 'Enter' },
      { type: 'Pack `boots` and a map.' },
    ],
  },
  'category-form': {
    window: 'local-only',
    height: 680,
    steps: [
      { click: 'Writing category' },
      { click: 'Create category…' },
      { fill: 'Name', with: 'Recipes' },
      { choose: 'For notes' },
      { click: 'Create' },
      // The button above the note has the name of the open category, so another one is open now.
      ...makeCategory('Work'),
      { click: 'Manage categories…' },
      { click: 'Recipes' },
    ],
    marks: { 1: 'Writing category', 2: 'For notes', 3: 'Save' },
  },
  'notes-form': {
    window: 'local-only',
    height: 560,
    steps: [
      { click: 'Writing category' },
      { click: 'Create category…' },
      { fill: 'Name', with: 'Ideas' },
      { choose: 'For notes' },
    ],
    marks: { 1: 'Writing category', 2: 'For notes', 3: 'Create' },
  },
  file: {
    window: 'local-only',
    height: 320,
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
    height: 440,
    steps: [
      { type: 'Water the plants' },
      { control: { fail: true } },
      { type: ' tonight' },
      { click: 'Not saved' },
    ],
    marks: { 1: 'Not saved', 2: 'Retry', 3: 'Copy writing' },
  },
  recovery: {
    window: 'recovery',
    height: 270,
    steps: [],
    marks: { 1: 'Retry', 2: 'Export files', 3: 'Preview recovery copy' },
  },
  chrome: {
    window: 'chrome',
    width: 340,
    height: 330,
    steps: [],
  },
  dashboard: {
    window: 'dashboard',
    width: 1120,
    height: 620,
    // In December, the year in review opens by itself.
    steps: [{ press: 'Escape' }],
  },
  'dashboard-parts': {
    window: 'dashboard',
    width: 1120,
    height: 620,
    steps: [{ press: 'Escape' }],
    marks: {
      1: 'Account',
      2: 'Toggle Sidebar',
      3: 'Add category',
      4: 'Manage categories',
      5: 'Year in review',
      6: 'July',
      7: '7 days',
    },
  },
  'settings-chrome': {
    window: 'settings',
    height: 365,
    steps: [
      { click: 'Chrome extension' },
      { show: 'Chrome extension', below: 90 },
    ],
    marks: { 1: 'Chrome extension', 2: 'Show Extension Folder' },
  },
  'settings-application': {
    window: 'settings',
    height: 380,
    steps: [],
    marks: { 1: SECTION, 2: 'Hide App Icon', 3: 'Show in Menu Bar' },
  },
  'settings-window': {
    window: 'settings',
    height: 275,
    steps: [{ choose: 'LiveEditor' }, { show: 'Keep on top', below: 80 }],
  },
  'settings-clear': {
    window: 'settings',
    height: 420,
    steps: [
      { choose: 'LiveEditor' },
      { click: 'Clear finished lines' },
      { show: 'Clear finished lines', below: 76 },
    ],
    marks: { 1: SECTION, 2: 'Clear finished lines', 3: 'Clear delay' },
  },
  'settings-daily-lines': {
    window: 'settings',
    height: 420,
    steps: [
      { choose: 'LiveEditor' },
      { fill: 'Daily lines', with: 'Stretch for ten minutes\nRead one page' },
      { show: 'Daily lines', below: 72 },
    ],
    marks: { 1: SECTION, 2: 'Daily lines', 3: 'Add to', 4: 'Save' },
  },
  'settings-agents': {
    window: 'settings',
    // The fixture opens this section by itself.
    state: 'agents-found',
    height: 420,
    steps: [],
    marks: { 1: SECTION, 2: 'Connect Codex' },
  },
  'settings-appearance': {
    window: 'settings',
    height: 352,
    steps: [{ choose: 'Appearance' }],
  },
  'settings-shortcuts': {
    window: 'settings',
    height: 350,
    steps: [{ choose: 'Shortcuts & Sound' }],
    marks: { 1: SECTION, 2: 'Toggle shortcut' },
  },
  'settings-sound': {
    window: 'settings',
    height: 380,
    steps: [
      { choose: 'Shortcuts & Sound' },
      { show: 'Shortcut opening sound', below: 80 },
    ],
    marks: { 1: SECTION, 2: 'Shortcut opening sound' },
  },
  'settings-updates': {
    window: 'settings',
    height: 180,
    steps: [{ choose: 'Updates' }],
    marks: { 1: 'Check for Updates' },
  },
  'settings-account': {
    window: 'settings',
    state: 'connect-confirm',
    height: 330,
    steps: [],
    marks: { 1: SECTION, 3: 'Connect this Mac' },
  },
  'settings-sign-out': {
    window: 'settings',
    state: 'signout-confirm',
    height: 245,
    steps: [],
    marks: { 1: SECTION, 2: 'Sign out' },
  },
}
