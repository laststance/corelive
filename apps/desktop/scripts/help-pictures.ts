/**
 * Makes the pictures of the help from the real windows of the app.
 *
 * It starts the headless fixtures of LiveEditor and Settings, uses them as a person would, and
 * saves each window in light and in dark. Run it again after a change of these windows:
 * `pnpm electron:build:ts && pnpm help:pictures`. A name as argument makes only that picture.
 *
 * @module help-pictures
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'

import type { PictureName } from '../../web/src/app/(site)/help/_content/types'

const here = fileURLToPath(new URL('.', import.meta.url))
const repository = resolve(here, '../../..')
const PICTURES = join(repository, 'apps/web/src/app/(site)/help/_pictures')
const TSX = join(repository, 'node_modules/tsx/dist/cli.mjs')
/** The width of the Settings window on a new Mac. */
const WIDTH = 360

/** One thing that a person does in the window. The script in the browser reads these. */
type Step =
  | { type: string }
  | { press: string }
  | { click: string }
  | { fill: string; with: string }
  | { choose: string }
  /** Scrolls until this text stands at the top, with some space above it. */
  | { show: string; below: number }
  /** Changes the fixture, for example so that saving fails. */
  | { control: Record<string, unknown> }

interface Picture {
  /** The fixture that `qa:offline-editor` or `qa:settings` offers. */
  window: 'local-only' | 'recovery' | 'settings'
  /** The state of Settings, as `qa-fixture-states.ts` names it. */
  state?: string
  /** Without one, the width of the Settings window; LiveEditor works at that width too. */
  width?: number
  height: number
  steps: Step[]
}

const finish = (line: string): Step[] => [
  { type: line },
  { press: 'Meta+Enter' },
  { press: 'End' },
  { press: 'Enter' },
]

/** The menu stays open afterwards, with the new category in its list. */
const makeCategory = (name: string): Step[] => [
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
  attention: {
    window: 'local-only',
    height: 440,
    steps: [
      { type: 'Water the plants' },
      { control: { fail: true } },
      { type: ' tonight' },
      { click: 'Not saved' },
    ],
  },
  recovery: { window: 'recovery', height: 380, steps: [] },
  'settings-application': { window: 'settings', height: 380, steps: [] },
  'settings-daily-lines': {
    window: 'settings',
    height: 380,
    steps: [
      { choose: 'LiveEditor' },
      { fill: 'Daily lines', with: 'Stretch for ten minutes\nRead one page' },
      { show: 'Daily lines', below: 72 },
    ],
  },
  'settings-appearance': {
    window: 'settings',
    height: 460,
    steps: [{ choose: 'Appearance' }],
  },
  'settings-shortcuts': {
    window: 'settings',
    height: 380,
    steps: [{ choose: 'Shortcuts & Sound' }],
  },
  'settings-updates': {
    window: 'settings',
    height: 180,
    steps: [{ choose: 'Updates' }],
  },
  'settings-account': {
    window: 'settings',
    state: 'account-attached',
    height: 240,
    steps: [],
  },
}

/**
 * Runs inside Playwright, in both color schemes. It is text, because the browser tool takes text.
 * `INPUT` is replaced by the picture, its address and the files to write.
 */
const BROWSER_SCRIPT = `async (page) => {
  const { url, width, height, steps, files } = INPUT;
  const browser = page.context().browser();
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({
      deviceScaleFactor: 2,
      colorScheme,
      reducedMotion: 'reduce',
      viewport: { width, height },
    });
    const view = await context.newPage();
    await view.goto(url[colorScheme]);
    await view.locator('textarea, select, h1').first().waitFor();
    await view.waitForTimeout(500);
    const named = (name) => view
      .getByRole('button', { name })
      .or(view.getByRole('combobox', { name }))
      .or(view.getByRole('option', { name }))
      .or(view.getByRole('textbox', { name }))
      .first();
    for (const step of steps) {
      if (step.type) await view.keyboard.type(step.type);
      else if (step.press) await view.keyboard.press(step.press);
      else if (step.click) await named(step.click).click();
      else if (step.fill) await view.getByRole('textbox', { name: step.fill }).fill(step.with);
      else if (step.choose) {
        const box = view.getByRole('checkbox', { name: step.choose });
        if (await box.count()) await box.check();
        else await view.getByLabel('Current settings section').selectOption(step.choose);
      } else if (step.show) {
        await view.getByText(step.show, { exact: true }).first().evaluate((element, below) => {
          if (element.closest('#completion-details')) {
            element.style.scrollMarginTop = below + 'px';
            element.scrollIntoView({ block: 'start' });
            return;
          }
          // The last setting can stand at the top too.
          element.closest('form, section').style.paddingBottom = '100vh';
          window.scrollBy({ top: element.getBoundingClientRect().top - below, behavior: 'instant' });
        }, step.below);
      } else if (step.control) {
        await view.request.post(url[colorScheme] + '/control', { data: step.control });
      }
      await view.waitForTimeout(350);
    }
    await view.waitForTimeout(900);
    await view.screenshot({ path: files[colorScheme], caret: 'hide' });
    await context.close();
  }
  return 'PICTURE_READY';
}`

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

/** Runs a command of the headless browser and returns what it says. */
function browser(...args: string[]): string {
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [join(repository, 'scripts/qa-browser.mjs'), ...args],
    { encoding: 'utf8' },
  )
  if (status !== 0) throw new Error(`${stdout}\n${stderr}`)
  return stdout
}

/** Makes one picture in both color schemes. Each scheme gets a fixture of its own, with an empty note. */
async function makePicture(
  name: PictureName,
  { window, state = 'application', width = WIDTH, height, steps }: Picture,
  folder: string,
): Promise<void> {
  const args =
    window === 'settings'
      ? ['scripts/qa-settings.ts']
      : ['scripts/qa-offline-editor.ts', '--fixture', window]
  const started: ChildProcess[] = []
  try {
    const addresses = await Promise.all([
      startFixture(args, started),
      startFixture(args, started),
    ])
    const [light, dark] = addresses.map((url) =>
      window === 'settings' ? `${url}/?state=${state}` : url,
    )
    const files = {
      light: join(folder, `${name}-light.png`),
      dark: join(folder, `${name}-dark.png`),
    }
    const input = JSON.stringify({
      url: { light, dark },
      width,
      height,
      steps,
      files,
    })
    const said = browser('run-code', BROWSER_SCRIPT.replace('INPUT', input))
    if (!said.includes('PICTURE_READY') || said.includes('### Error'))
      throw new Error(`${name}: ${said}`)
    for (const file of Object.values(files))
      await sharp(file)
        .webp({ quality: 90, nearLossless: true })
        .toFile(join(PICTURES, `${file.slice(folder.length + 1, -4)}.webp`))
    process.stdout.write(`${name}\n`)
  } finally {
    for (const fixture of started) fixture.kill('SIGTERM')
  }
}

const only = process.argv[2]
const folder = await mkdtemp(join(tmpdir(), 'corelive-pictures-'))
browser('open', 'about:blank')
try {
  for (const [name, picture] of Object.entries(PICTURE_STEPS))
    if (!only || name === only)
      await makePicture(name as PictureName, picture, folder)
} finally {
  browser('close')
  await rm(folder, { recursive: true, force: true })
}
