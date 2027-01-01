/**
 * Makes the pictures of the listing in the Chrome Web Store, from the real windows of CoreLive.
 *
 * Run it after a change of the small window of the extension or of LiveEditor: `pnpm build:assets &&
 * pnpm electron:build:ts && pnpm store:pictures`. It writes into `chrome-extension/store`, and a
 * person uploads the pictures in the dashboard of the store.
 *
 * The store asks for 1280 x 800 and shows it in 640 x 400, so a window stands there at twice its size.
 * https://developer.chrome.com/docs/webstore/images
 */
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

import { RELEASE_STAGE } from '@corelive/desktop-contract/release-stage'

import { installChromeStandIn } from './chromeStandIn.mjs'
import {
  afternoon,
  desktop,
  READ_PAGE,
  startLiveEditor,
  startPopup,
} from './realWindows.mjs'

const require = createRequire(path.join(desktop, '../../package.json'))
const { chromium } = require('playwright-core')
const sharp = require('sharp')
const pictures = path.join(desktop, 'chrome-extension/store')

/** The width of LiveEditor beside the words, in pixels of its own. */
const EDITOR_WIDTH = 340
const EDITOR_HEIGHT = 352

const browser = await chromium.launch()

/**
 * Opens a window, lets `prepare` bring it to its state, and takes its picture at twice its size.
 * @returns The picture as an address for `<img>`.
 * @example await takeWindow(url, { width: 340, height: 352 }, async (page) => page.keyboard.type('Hi'))
 */
async function takeWindow(url, viewport, prepare, colorScheme = 'light') {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    colorScheme,
    timezoneId: afternoon,
  })
  await context.addInitScript(installChromeStandIn, {
    page: READ_PAGE,
    category: 'Reading',
  })
  const page = await context.newPage()
  await page.goto(url)
  const clip = await prepare(page)
  const png = await page.screenshot({ clip: clip ?? undefined })
  await context.close()
  return `data:image/png;base64,${png.toString('base64')}`
}

/** Opens the small window of the extension on the page. */
async function takePopup(colorScheme) {
  const popup = await startPopup()
  try {
    return await takeWindow(
      popup.url,
      { width: 340, height: 400 },
      async (page) => {
        await page.getByRole('button', { name: 'Add to finished' }).waitFor()
        await page.waitForTimeout(500)
        // Chrome makes the small window as large as its content.
        const { width, height } = await page.evaluate(() => {
          const box = document.body.getBoundingClientRect()
          return { width: Math.ceil(box.width), height: Math.ceil(box.height) }
        })
        // A window that is higher than its picture would be cut without a word.
        if (height * 2 > 760) throw new Error(`The popup is ${height} px high`)
        return { x: 0, y: 0, width, height }
      },
      colorScheme,
    )
  } finally {
    popup.stop()
  }
}

/** Opens LiveEditor with one of the fixtures of `qa-offline-editor.ts`. */
async function takeEditor(fixture, prepare) {
  const editor = await startLiveEditor(fixture)
  // A failed step must not leave the server of the fixture behind.
  process.once('exit', editor.stop)
  try {
    return await takeWindow(
      editor.url,
      { width: EDITOR_WIDTH, height: EDITOR_HEIGHT },
      prepare,
    )
  } finally {
    process.off('exit', editor.stop)
    editor.stop()
  }
}

/** Makes a category with the menu above the note, which then is the one that the note belongs to. */
async function makeCategory(page, name) {
  await page.getByRole('combobox', { name: 'Writing category' }).click()
  await page.getByText('New category…').click()
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  await page.getByRole('button', { name: 'Create' }).click()
}

/** Draws HTML and saves it as a PNG without transparency, as the store wants it. */
async function draw(name, width, height, html) {
  const context = await browser.newContext({ viewport: { width, height } })
  const page = await context.newPage()
  await page.setContent(html)
  await page.evaluate(async () =>
    Promise.all([...document.images].map(async (image) => image.decode())),
  )
  await sharp(await page.screenshot())
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(pictures, name))
  await context.close()
  process.stdout.write(`saved ${name}\n`)
}

/** The colors are `quiet-fill`, `ink`, `quiet-text` and `line` of DESIGN.md. */
const SCREENSHOT_STYLE = `
  * { box-sizing: border-box; margin: 0; }
  body {
    display: grid; grid-template-columns: 1fr 680px; align-items: center; gap: 36px;
    width: 1280px; height: 800px; padding: 0 44px 0 64px; overflow: hidden;
    background: oklch(0.97 0 0); color: oklch(0.145 0 0);
    font: 400 28px/1.45 -apple-system, BlinkMacSystemFont, sans-serif;
  }
  h1 { font-size: 58px; font-weight: 600; line-height: 1.08; letter-spacing: -0.025em; text-wrap: balance; }
  p { margin-top: 28px; color: oklch(0.43 0 0); text-wrap: pretty; }
  p:has(kbd) { margin-top: 36px; }
  kbd {
    display: inline-block; padding: 0 14px; border: 2px solid oklch(0.85 0 0); border-radius: 12px;
    background: oklch(1 0 0); color: oklch(0.145 0 0); font: inherit; font-size: 26px; line-height: 48px;
  }
  .window {
    display: block; border: 2px solid oklch(0.87 0 0); border-radius: 20px;
    box-shadow: 0 20px 30px -6px rgb(0 0 0 / 0.12), 0 8px 12px -8px rgb(0 0 0 / 0.12);
  }
`

/** One sentence at the left, and one real window at the right. */
async function drawScreenshot(name, { title, text, window, width }) {
  await draw(
    name,
    1280,
    800,
    `<!doctype html><style>${SCREENSHOT_STYLE}</style>
     <div><h1>${title}</h1>${text}</div>
     <img class="window" src="${window}" width="${width}" alt="">`,
  )
}

/** `day-0-dark` to `day-4-dark` of DESIGN.md. */
const DAYS = [
  'oklch(0.22 0.012 40)',
  'oklch(0.32 0.06 50)',
  'oklch(0.45 0.1 55)',
  'oklch(0.58 0.13 60)',
  'oklch(0.7 0.15 65)',
]

/**
 * The picture that the store shows in its lists: the app, one finished line, and days of a made-up
 * year, on dark paper. Without the small one the store puts an item behind those that have it.
 */
async function drawPromo(name, { width, height, cell, text }) {
  // The icon of the extension has 1/8 of empty edge.
  const icon = await readFile(
    path.join(desktop, 'dist-electron/chrome-extension/icons/icon-128x128.png'),
    'base64',
  )
  const gap = cell / 5.5
  const weeks = Math.ceil(width / (cell + gap)) + 1
  // Full and calm weeks follow each other, as in the fixture of the year.
  const days = Array.from({ length: weeks * 4 }, (_, index) => {
    const noise = Math.abs(Math.sin(index * 12.9898) * 43758.5453) % 1
    const season = 0.55 + 0.45 * Math.sin((index % weeks) / 2.6)
    const level = Math.min(4, Math.floor(noise * season * 6))
    return `<i style="background:${DAYS[level]}"></i>`
  }).join('')
  await draw(
    name,
    width,
    height,
    `<!doctype html><style>
      * { box-sizing: border-box; margin: 0; }
      body {
        position: relative; width: ${width}px; height: ${height}px; overflow: hidden;
        padding: ${text * 0.8}px ${text}px; background: oklch(0.145 0 0); color: oklch(0.985 0 0);
        font: 600 ${text * 0.72}px/1 -apple-system, BlinkMacSystemFont, sans-serif; letter-spacing: -0.02em;
      }
      header { display: flex; align-items: center; gap: ${text * 0.16}px; margin-left: ${-text / 6}px; }
      small { color: oklch(0.708 0 0); font-size: ${text * 0.44}px; font-weight: 400; letter-spacing: 0; transform: translateY(${text * 0.08}px); }
      p { display: flex; align-items: center; gap: ${text * 0.3}px; margin-top: ${text * 0.5}px; font-size: ${text}px; font-weight: 400; white-space: nowrap; }
      s { text-decoration-thickness: ${text / 16}px; }
      div {
        position: absolute; left: ${-cell / 2}px; bottom: ${-cell / 2}px; display: grid;
        grid-template-columns: repeat(${weeks}, ${cell}px); gap: ${gap}px;
      }
      i { height: ${cell}px; border-radius: ${cell / 5}px; }
    </style>
    <header><img src="data:image/png;base64,${icon}" width="${(text * 4) / 3}" alt="">CoreLive <small>${RELEASE_STAGE}</small></header>
    <p><svg viewBox="0 0 16 16" width="${text}" fill="none" stroke="oklch(0.708 0 0)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg><s>${READ_PAGE.title}</s></p>
    <div>${days}</div>`,
  )
}

try {
  await drawScreenshot('1-add-the-page.png', {
    title: 'Add the page you just read.',
    text: '<p><kbd>⌥ option</kbd> <kbd>⇧ shift</kbd> <kbd>K</kbd></p><p>Needs CoreLive for Mac.</p>',
    window: await takePopup(),
    width: 680,
  })

  await drawScreenshot('2-finished-lines.png', {
    title: 'It is a finished line, like all the others.',
    text: '<p>With its day, its time and its category.</p>',
    window: await takeEditor('local-only', async (page) => {
      const note = page.getByRole('textbox').first()
      for (const [category, line] of [
        [null, 'Pay the rent'],
        [null, 'Fix the lamp'],
        ['Reading', `${READ_PAGE.title} ${READ_PAGE.url}`],
      ]) {
        if (category) await makeCategory(page, category)
        await note.click()
        await page.keyboard.type(line)
        await page.keyboard.press('Meta+Enter')
        await page.keyboard.press('End')
        await page.keyboard.press('Enter')
      }
      await page.waitForTimeout(6500)
      await page.getByRole('button', { name: 'Details' }).click()
      await page.waitForTimeout(800)
      await page.getByText('Today', { exact: true }).evaluate((day) => {
        document.activeElement?.blur()
        // Closer, because the edge of the search field would stand above it, cut in two.
        day.style.scrollMarginTop = '8px'
        day.scrollIntoView({ block: 'start' })
      })
      await page.waitForTimeout(200)
    }),
    width: EDITOR_WIDTH * 2,
  })

  await drawScreenshot('3-your-year.png', {
    title: 'It stays in your year.',
    text: '<p>Each square is a day. The more you finish, the warmer it is.</p>',
    window: await takeEditor('year', async (page) => {
      // This fixture opens with Your year, like the app after a visit there.
      await page.getByText('In the last 365 days').waitFor()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(800)
      // The last months, with today.
      await page.getByText('Fullest day of the month').evaluate((legend) => {
        document.activeElement?.blur()
        legend.style.scrollMarginBottom = '16px'
        legend.scrollIntoView({ block: 'end' })
      })
      await page.waitForTimeout(200)
    }),
    width: EDITOR_WIDTH * 2,
  })

  await drawScreenshot('4-what-it-takes.png', {
    title: 'It takes only the title and the address.',
    text: '<p>And only when you press the button.</p>',
    window: await takePopup('dark'),
    width: 680,
  })

  await drawPromo('promo-small.png', {
    width: 440,
    height: 280,
    cell: 22,
    text: 32,
  })
  await drawPromo('promo-marquee.png', {
    width: 1400,
    height: 560,
    cell: 44,
    text: 84,
  })
} finally {
  await browser.close()
}
