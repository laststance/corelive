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
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import {
  chromium,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
} from 'playwright-core'
import sharp from 'sharp'

import { HELP_VERSION } from '../../web/src/app/(site)/help/_content/version'

import { drawPicture } from './help/drawPicture'
import {
  EDITOR_WIDTH,
  PICTURE_SCENES,
  SETTINGS_WIDTH,
  type Picture,
} from './help/scenes'

const here = fileURLToPath(new URL('.', import.meta.url))
const repository = resolve(here, '../../..')
const PICTURES = join(repository, 'apps/web/src/app/(site)/help/_pictures')
const EXTENSION = join(
  repository,
  'apps/desktop/dist-electron/chrome-extension',
)
const TSX = join(repository, 'node_modules/tsx/dist/cli.mjs')
/** Gives the fixture and its worker the time of the pictures. */
const CLOCK = new URL('./help/pictureClock.mjs', import.meta.url).href
/** The picture without a window. */
const MENU_BAR_ICON = 'menu-bar-icon'
/** Twice the height that the icon has in the menu bar, and twice again for a sharp picture. */
const ICON_PX = 72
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
    env: {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${CLOCK}`,
    },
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
  const types: Readonly<Record<string, string>> = {
    'popup.html': 'text/html',
    'popup.css': 'text/css',
    'popup.js': 'text/javascript',
  }
  const server = createServer((request, response) => {
    const file = request.url?.slice(1) ?? ''
    const type = types[file]
    if (!type) return void response.writeHead(404).end()
    void readFile(join(EXTENSION, file)).then(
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

/**
 * Opens a Chrome without a window and with the extension of CoreLive in it, for the picture of its own page.
 *
 * Its profile is new and goes away afterwards. Chrome takes its colors from there, and not from the page.
 */
async function openChromeWithExtension(
  options: BrowserContextOptions,
): Promise<BrowserContext> {
  const profile = await mkdtemp(join(tmpdir(), 'corelive-help-chrome-'))
  /** Chrome still writes a little after its end. What is left then lies in the folder for temporary files. */
  const removeProfile = async (): Promise<void> =>
    rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    }).catch(() => undefined)
  const mode = options.colorScheme === 'dark' ? 2 : 1
  try {
    await mkdir(join(profile, 'Default'))
    await writeFile(
      join(profile, 'Default/Preferences'),
      JSON.stringify({
        browser: { theme: { color_scheme: mode, color_scheme2: mode } },
      }),
    )
    const context = await chromium.launchPersistentContext(profile, {
      ...options,
      // The small headless browser of the other pictures has no page for extensions.
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
      ],
    })
    context.once('close', () => void removeProfile())
    return context
  } catch (error) {
    await removeProfile()
    throw error
  }
}

/** Makes one picture in both color schemes. Each scheme gets a fixture of its own, with an empty note. */
async function makePicture(
  browser: Browser,
  name: string,
  {
    window,
    state = 'application',
    width = window === 'settings' ? SETTINGS_WIDTH : EDITOR_WIDTH,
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
        return `${await startFixture(['scripts/qa-settings.ts'], started)}/?state=${state}&version=${HELP_VERSION}`
      if (window === 'chrome-extensions') return 'chrome://extensions/'
      if (typeof window !== 'string') return window.drawing
      if (
        window === 'dashboard' ||
        window === 'skill-tree' ||
        window === 'appearance' ||
        window === 'sign-in-window'
      )
        return `${await startFixture(['../web/scripts/qa-dashboard.ts'], started)}/?view=${window === 'dashboard' ? 'home' : window}&activity=english`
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
          window === 'chrome-extensions' ? openChromeWithExtension : undefined,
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

/**
 * Makes the picture of the icon in the menu bar, from the file that CoreLive gives to macOS.
 *
 * macOS draws the icon in black or white, whatever fits the menu bar, so this does the same.
 */
async function makeIconPicture(name: string): Promise<void> {
  const icon = join(
    repository,
    'apps/desktop/build/icons/tray/trayTemplate@2x.png',
  )
  for (const [colorScheme, background] of [
    ['light', '#f5f5f5'],
    ['dark', '#262626'],
  ] as const) {
    const shape = sharp(icon).resize({ height: ICON_PX })
    await sharp({
      create: { width: 240, height: 112, channels: 4, background },
    })
      .composite([
        {
          input: await (
            colorScheme === 'dark' ? shape.negate({ alpha: false }) : shape
          )
            .png()
            .toBuffer(),
        },
      ])
      .webp({ quality: 90, nearLossless: true })
      .toFile(join(PICTURES, `${name}-${colorScheme}.webp`))
  }
  process.stdout.write(`${name}\n`)
}

const only = process.argv[2]
const names = [...Object.keys(PICTURE_SCENES), MENU_BAR_ICON]
if (only && !names.includes(only))
  throw new Error(
    `There is no picture ${only}. Choose one of: ${names.join(', ')}.`,
  )
if (!only || only === MENU_BAR_ICON) await makeIconPicture(MENU_BAR_ICON)
// A browser of its own: the one of `pnpm qa:browser` can be in use.
const browser = await chromium.launch()
try {
  for (const [name, picture] of Object.entries(PICTURE_SCENES))
    if (!only || name === only) await makePicture(browser, name, picture)
} finally {
  await browser.close()
}
