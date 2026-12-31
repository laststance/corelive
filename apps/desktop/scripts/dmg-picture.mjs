/**
 * Draws the picture behind the two icons in the window of the DMG.
 *
 * `electron-builder.json` puts CoreLive at 130, 220 and Applications at 410, 220 in a window of
 * 540 by 380. Run `pnpm dmg:picture` after a change of one of them. The app never loads it.
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(path.join(desktop, '../../package.json'))
const { chromium } = require('playwright-core')

const PICTURE = `
<style>
  body { margin: 0 }
  text { font: 500 16px system-ui, sans-serif; letter-spacing: -0.01em }
</style>
<svg width="540" height="380" viewBox="0 0 540 380" xmlns="http://www.w3.org/2000/svg">
  <rect width="540" height="380" fill="BACK" />
  <text x="270" y="92" text-anchor="middle" fill="INK">Open CoreLive, or drag it to Applications.</text>
  <g fill="none" stroke="INK" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M202 220H338" />
    <path d="M328 210L338 220L328 230" />
  </g>
</svg>`

const browser = await chromium.launch()
// Finder takes the second file on a Retina display.
for (const [scale, name] of [
  [1, 'dmg-background.png'],
  [2, 'dmg-background@2x.png'],
]) {
  const page = await browser.newPage({
    viewport: { width: 540, height: 380 },
    deviceScaleFactor: scale,
  })
  await page.setContent(
    PICTURE.replaceAll('BACK', '#ffffff').replaceAll('INK', '#0a0a0a'),
  )
  await page.screenshot({ path: path.join(desktop, 'build', name) })
  process.stdout.write(`saved build/${name}\n`)
}
await browser.close()
