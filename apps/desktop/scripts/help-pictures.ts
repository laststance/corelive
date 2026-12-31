/**
 * Makes the pictures of the help from the real windows of the app.
 *
 * It starts the headless fixtures of LiveEditor, Settings and CoreLive Dashboard, and the small
 * window of the Chrome extension. It uses them as a person would, draws the numbers of the steps on
 * them, and saves each one in light and in dark. Run it again after a change of these windows:
 * `pnpm build:assets && pnpm electron:build:ts && pnpm help:pictures`. A name as argument makes only that picture.
 *
 * @module help-pictures
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { chromium, type Browser } from 'playwright-core'
import sharp from 'sharp'

import type { PictureName } from '../../web/src/app/(site)/help/_content/types'

import { drawPicture, type Scene, type WindowStep } from './help/drawPicture'

const here = fileURLToPath(new URL('.', import.meta.url))
const repository = resolve(here, '../../..')
const PICTURES = join(repository, 'apps/web/src/app/(site)/help/_pictures')
const TSX = join(repository, 'node_modules/tsx/dist/cli.mjs')
/** The width of the Settings window on a new Mac. */
const WIDTH = 360
/** As narrow as LiveEditor can be with all buttons in one row. A new Mac opens it at 480. */
const EDITOR_WIDTH = 460

interface Picture {
  /** The fixture that `qa:offline-editor` or `qa:settings` offers. */
  window:
    'local-only' | 'year' | 'recovery' | 'settings' | 'dashboard' | 'chrome'
  /** The state of Settings, as `qa-fixture-states.ts` names it. */
  state?: string
  /** Without one, {@link WIDTH} for Settings and {@link EDITOR_WIDTH} for LiveEditor. */
  width?: number
  height: number
  steps: WindowStep[]
  /** The numbers on the picture, as {@link Scene} has them. */
  marks?: Scene['marks']
}

/** The menu at the top of Settings, by its name for screen readers. */
const SECTION = 'after:Current settings section'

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

const PICTURE_STEPS: Readonly<Record<PictureName, Picture>> = {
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
      2: 'above:Your year',
      3: 'above:Undo last completion',
      4: 'after:Follow Spaces',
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
    marks: { 1: 'Export files', 2: 'Preview recovery copy' },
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
      2: 'above:Toggle Sidebar',
      3: 'Add category',
      4: 'Manage categories',
      5: 'Year in review',
      6: 'above:July',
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
      { show: 'Clear finished lines', below: 90 },
    ],
    marks: { 1: SECTION, 2: 'Clear finished lines', 3: 'Clear delay' },
  },
  'settings-daily-lines': {
    window: 'settings',
    height: 480,
    steps: [
      { choose: 'LiveEditor' },
      { fill: 'Daily lines', with: 'Stretch for ten minutes\nRead one page' },
      { show: 'Daily lines', below: 72 },
    ],
    marks: { 1: SECTION, 2: 'Daily lines', 3: 'Add to', 4: 'Save' },
  },
  'settings-appearance': {
    window: 'settings',
    height: 460,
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
  },
  'settings-account': {
    window: 'settings',
    state: 'connect-confirm',
    height: 380,
    steps: [],
    marks: { 1: SECTION, 3: 'Connect this Mac' },
  },
  'settings-sign-out': {
    window: 'settings',
    state: 'signout-confirm',
    height: 245,
    steps: [],
    marks: { 2: 'Sign out' },
  },
}

/** Starts a fixture and waits for its address.
 * @param started - Gets the process at once, so that it can be stopped when another one fails to start.
 * @throws When the fixture ends before it has an address, for example without a build.
 */
async function startFixture(
  args: string[],
  started: ChildProcess[],
): Promise<string> {
  const child = spawn(process.execPath, [TSX, ...args], {
    cwd: join(repository, 'apps/desktop'),
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  started.push(child)
  for await (const line of createInterface({ input: child.stdout }))
    if (line.startsWith('{')) {
      const { url } = JSON.parse(line) as { url: string }
      return url.replace(/\/$/, '')
    }
  throw new Error(`${args.join(' ')} did not start.`)
}

/** Offers the built Chrome extension at an address, because a page from a file may load no modules. */
async function serveExtension(): Promise<{ url: string; close: () => void }> {
  const folder = join(repository, 'apps/desktop/dist-electron/chrome-extension')
  const types: Readonly<Record<string, string>> = {
    'popup.html': 'text/html',
    'popup.css': 'text/css',
    'popup.js': 'text/javascript',
  }
  const server = createServer((request, response) => {
    const file = request.url?.slice(1) ?? ''
    const type = types[file]
    if (!type) return void response.writeHead(404).end()
    void readFile(join(folder, file)).then(
      (content) =>
        response.writeHead(200, { 'content-type': type }).end(content),
      () => response.writeHead(404).end(),
    )
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/popup.html`,
    close: () => server.close(),
  }
}

/** Makes one picture in both color schemes. Each scheme gets a fixture of its own, with an empty note. */
async function makePicture(
  browser: Browser,
  name: PictureName,
  {
    window,
    state = 'application',
    width = window === 'settings' ? WIDTH : EDITOR_WIDTH,
    height,
    steps,
    marks = {},
  }: Picture,
): Promise<void> {
  const started: ChildProcess[] = []
  const extension = window === 'chrome' ? await serveExtension() : null
  try {
    const open = async (): Promise<string> => {
      if (extension) return extension.url
      if (window === 'settings')
        return `${await startFixture(['scripts/qa-settings.ts'], started)}/?state=${state}`
      if (window === 'dashboard')
        return `${await startFixture(['../web/scripts/qa-dashboard.ts'], started)}/?view=home&activity=year`
      return startFixture(
        ['scripts/qa-offline-editor.ts', '--fixture', window],
        started,
      )
    }
    const [light, dark] = await Promise.all([open(), open()])
    for (const [colorScheme, url] of [
      ['light', light],
      ['dark', dark],
    ] as const)
      await sharp(
        await drawPicture(
          browser,
          { url, width, height, steps, marks },
          colorScheme,
        ),
      )
        .webp({ quality: 90, nearLossless: true })
        .toFile(join(PICTURES, `${name}-${colorScheme}.webp`))
    process.stdout.write(`${name}\n`)
  } finally {
    extension?.close()
    for (const fixture of started) fixture.kill('SIGTERM')
  }
}

const only = process.argv[2]
if (only && !(only in PICTURE_STEPS))
  throw new Error(
    `There is no picture ${only}. Choose one of: ${Object.keys(PICTURE_STEPS).join(', ')}.`,
  )
// A browser of its own: the one of `pnpm qa:browser` can be in use.
const browser = await chromium.launch()
try {
  for (const [name, picture] of Object.entries(PICTURE_STEPS))
    if (!only || name === only)
      await makePicture(browser, name as PictureName, picture)
} finally {
  await browser.close()
}
