/**
 * Fails when a public page is wider than its window, or when the strikes of the note on the start page
 * leave their lines, in Chromium or in WebKit.
 *
 * Safari breaks lines by other rules than Chrome, so a check in one browser misses what a visitor of the
 * other one sees. Run it against a production build before a pull request that changes a public page:
 * `pnpm qa:widths http://localhost:4991`. It reads the pages from `/sitemap.xml` and needs no account.
 */
import { chromium, webkit } from 'playwright-core'

const WIDTHS = [320, 390, 768, 1024, 1440]
/** Rounding of the browser. */
const TOLERANCE_PX = 1

const [base, proxy] = process.argv.slice(2)
if (!base || !URL.canParse(base)) {
  process.stderr.write(
    'Usage: pnpm qa:widths <address of the website> [proxy for all other hosts]\nExample: pnpm qa:widths http://localhost:4991\n',
  )
  process.exit(2)
}

/** Reads the paths of all public pages. */
async function readPaths() {
  const response = await fetch(new URL('/sitemap.xml', base))
  if (!response.ok)
    throw new Error(`${base}/sitemap.xml answered with ${response.status}`)
  const text = await response.text()
  const paths = [...text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, address]) => new URL(address).pathname,
  )
  // Nothing measured must not look like nothing wrong.
  if (paths.length === 0) throw new Error(`${base}/sitemap.xml names no page`)
  return paths
}

/** Finds what sticks out of the window: the width that is too much, and the element that causes it. */
function findOverflow() {
  const width = document.documentElement.clientWidth
  const excess = document.documentElement.scrollWidth - width
  if (excess <= 0) return { excess: 0, cause: '' }
  const [widest] = [...document.body.querySelectorAll('*')]
    .map((element) => ({
      element,
      right: element.getBoundingClientRect().right,
    }))
    .sort((left, right) => right.right - left.right)
  const { element } = widest
  return {
    excess,
    cause: `<${element.localName}> “${element.textContent.trim().slice(0, 40)}”`,
  }
}

/** Compares the drawn strikes with the rows of the field under them. The field and the strikes are two layers. */
function findLooseStrikes() {
  const field = document.querySelector('textarea')
  if (!field) return 'there is no note'
  const { top, bottom } = field.getBoundingClientRect()
  const strikes = [...document.querySelectorAll('[data-finished-title]')].map(
    (strike) => strike.getBoundingClientRect(),
  )
  if (strikes.length === 0) return 'no line has a strike'
  const loose = strikes.filter(
    (strike) => strike.top < top || strike.bottom > bottom,
  )
  return loose.length === 0
    ? null
    : `${loose.length} of ${strikes.length} strikes are outside of the note, the first ${Math.round(loose[0].top - bottom)} px below it`
}

const paths = await readPaths()
const problems = []
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    proxy ? { proxy: { server: proxy, bypass: 'localhost' } } : {},
  )
  try {
    const page = await browser.newPage()
    for (const path of paths) {
      const response = await page.goto(new URL(path, base).href, {
        waitUntil: 'load',
      })
      // An error page fits every window.
      if (!response?.ok()) {
        problems.push(
          `${engine.name()} ${path}: answered with ${response?.status()}`,
        )
        continue
      }
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 })
        const { excess, cause } = await page.evaluate(findOverflow)
        if (path === '/') {
          await page.locator('textarea').waitFor()
          const loose = await page.evaluate(findLooseStrikes)
          if (loose)
            problems.push(`${engine.name()} ${width} px ${path}: ${loose}`)
        }
        if (excess > TOLERANCE_PX)
          problems.push(
            `${engine.name()} ${width} px ${path}: ${excess} px too wide, by ${cause}`,
          )
      }
    }
  } finally {
    await browser.close()
  }
}
for (const problem of problems) process.stdout.write(`✗ ${problem}\n`)
process.stdout.write(
  `${paths.length} pages, ${WIDTHS.length} widths, Chromium and WebKit: ${problems.length} problems.\n`,
)
process.exitCode = problems.length > 0 ? 1 : 0
