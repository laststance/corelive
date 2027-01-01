/**
 * Takes the pictures of the real app that the start page of the website shows.
 *
 * Run it after a change of LiveEditor or of the Chrome popup: `pnpm build:assets && pnpm
 * electron:build:ts && pnpm site:pictures`. It draws the built screens in
 * a headless browser with made-up lines and an own workspace, and needs no account.
 */
import { createRequire } from 'node:module'
import path from 'node:path'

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
const pictures = path.join(desktop, '../web/src/app/(site)/_landing/pictures')

/** The lines of the made-up day; the page lists the same ones at 21:50. */
const LINES = ['Send the invoice', 'Pay the rent', 'Fix the lamp']
const OPEN_LINE = 'Call Ada about Friday'

/** Saves what the page shows as WebP. */
async function save(page, name) {
  const png = await page.screenshot()
  await sharp(png).webp({ quality: 90 }).toFile(path.join(pictures, name))
  process.stdout.write(`saved ${name}\n`)
}

const browser = await chromium.launch()
const popup = await startPopup()
try {
  for (const colorScheme of ['light', 'dark']) {
    const editor = await startLiveEditor()
    // A failed step must not leave the server of the fixture behind.
    process.once('exit', editor.stop)
    const context = await browser.newContext({
      viewport: { width: 480, height: 340 },
      deviceScaleFactor: 2,
      colorScheme,
    })
    const page = await context.newPage()
    await page.goto(editor.url)
    const note = page.getByRole('textbox').first()
    await note.click()
    for (const line of LINES) {
      await page.keyboard.type(line)
      await page.keyboard.press('Meta+Enter')
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
    }
    await page.keyboard.type(OPEN_LINE)
    await page
      .getByRole('contentinfo')
      .getByText('Saved on this Mac', { exact: true })
      .waitFor()
    await save(page, `live-editor-${colorScheme}.webp`)
    await context.close()
    process.off('exit', editor.stop)
    editor.stop()

    const year = await startLiveEditor('year')
    process.once('exit', year.stop)
    const yearContext = await browser.newContext({
      viewport: { width: 480, height: 530 },
      // The download page shows it 560 points wide, and that is still sharp on a Mac.
      deviceScaleFactor: 2.5,
      colorScheme,
      timezoneId: afternoon,
    })
    const yearPage = await yearContext.newPage()
    await yearPage.goto(year.url)
    // This fixture opens with Your year, like the app after a visit there.
    await yearPage.getByText('In the last 365 days').waitFor()
    await yearPage.mouse.move(0, 0)
    await yearPage.waitForTimeout(800)
    // It stands at the lines of today with the focus on the title; the picture shows neither.
    await yearPage.evaluate(() => {
      document.activeElement?.blur()
      for (const element of document.querySelectorAll('*'))
        element.scrollTop = 0
    })
    await yearPage.waitForTimeout(200)
    await save(yearPage, `year-${colorScheme}.webp`)
    await yearContext.close()
    process.off('exit', year.stop)
    year.stop()

    const popupContext = await browser.newContext({
      viewport: { width: 360, height: 330 },
      deviceScaleFactor: 2,
      colorScheme,
    })
    await popupContext.addInitScript(installChromeStandIn, {
      page: READ_PAGE,
      category: 'Reading',
    })
    const popupPage = await popupContext.newPage()
    await popupPage.goto(popup.url)
    await popupPage.getByRole('button', { name: 'Add to finished' }).waitFor()
    await popupPage.waitForTimeout(500)
    // Chrome makes the popup as large as its content.
    const size = await popupPage.evaluate(() => {
      const { width, height } = document.body.getBoundingClientRect()
      return { width: Math.ceil(width), height: Math.ceil(height) }
    })
    await popupPage.setViewportSize(size)
    await save(popupPage, `chrome-popup-${colorScheme}.webp`)
    await popupContext.close()
  }
} finally {
  popup.stop()
  await browser.close()
}
