/**
 * Uses a window of CoreLive in a headless browser as a person would, and takes a picture of it.
 *
 * `help-pictures.ts` calls it for each picture of the help, once in light and once in dark.
 *
 * @module drawPicture
 */
import type { Browser, Locator, Page } from 'playwright-core'

import { installChromeStandIn } from '../chromeStandIn.mjs'

/** One thing that a person does in the window. */
export type WindowStep =
  | { type: string }
  | { press: string }
  | { click: string }
  | { fill: string; with: string }
  | { choose: string }
  /** Scrolls until this text is at the top, with some space above it. */
  | { show: string; below: number }
  /** Takes the focus away, so that no ring is on the picture. */
  | { blur: true }
  /** Changes the fixture, for example so that saving fails. */
  | { control: Record<string, unknown> }

/** What {@link drawPicture} needs to know about one picture. */
export interface Scene {
  url: string
  width: number
  height: number
  steps: readonly WindowStep[]
  /**
   * The number of each step of the article, with the name of what it is about. `above:` leaves the
   * left side of it free, and `after:` puts the number behind it.
   */
  marks: Readonly<Record<number, string>>
}

/** A number and the place that it points at. */
interface Badge {
  number: string
  box: { x: number; y: number; width: number; height: number }
  /** A switch, a checkbox or a slider, which a number on its edge would cover. */
  isSmall: boolean
  isControl: boolean
  place: 'above' | 'after' | 'beside'
}

/** The page that the extension adds, in place of the one that is open in Chrome. */
const READ_PAGE = {
  title: 'How to repot a fern',
  url: 'https://example.com/ferns',
}

/** Every control that has a name, whatever it is. */
const named = (page: Page, name: string, exact = false): Locator =>
  (['combobox', 'option', 'textbox', 'switch', 'checkbox', 'slider'] as const)
    .map((role) => page.getByRole(role, { name, exact }))
    .reduce(
      (all, each) => all.or(each),
      page.getByRole('button', { name, exact }),
    )

/** Finds the first match that a person can see. Rows can be scrolled away, and still be in the page. */
async function firstSeen(matches: Locator): Promise<Locator | null> {
  for (const match of await matches.all()) {
    const isSeen = await match.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      const top = document.elementFromPoint(x + width / 2, y + height / 2)
      return top !== null && (element.contains(top) || top.contains(element))
    })
    if (isSeen) return match
  }
  return null
}

/** Does one step in the window.
 * @throws When there is nothing with the name of the step, or the fixture refuses the change.
 */
async function perform(
  page: Page,
  url: string,
  step: WindowStep,
): Promise<void> {
  if ('type' in step) await page.keyboard.type(step.type)
  else if ('press' in step) await page.keyboard.press(step.press)
  else if ('click' in step) await named(page, step.click).first().click()
  else if ('fill' in step)
    await page.getByRole('textbox', { name: step.fill }).fill(step.with)
  else if ('choose' in step) {
    const box = page.getByRole('checkbox', { name: step.choose })
    if ((await box.count()) > 0) await box.check()
    else
      await page
        .getByLabel('Current settings section')
        .selectOption(step.choose)
  } else if ('show' in step)
    await page
      .getByText(step.show, { exact: true })
      .first()
      .evaluate((element, below) => {
        const target = element as HTMLElement
        if (target.closest('#completion-details')) {
          target.style.scrollMarginTop = `${below}px`
          target.scrollIntoView({ block: 'start' })
          return
        }
        // The last setting can be at the top too.
        const section = target.closest<HTMLElement>('form, section')
        if (section) section.style.paddingBottom = '100vh'
        window.scrollBy({
          top: target.getBoundingClientRect().top - below,
          behavior: 'instant',
        })
      }, step.below)
  else if ('blur' in step)
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur()
    })
  else {
    const answer = await page.request.post(`${url}/control`, {
      data: step.control,
    })
    if (!answer.ok())
      throw new Error(
        `The fixture refused ${JSON.stringify(step.control)}: ${await answer.text()}`,
      )
  }
}

/** Finds the place of each number.
 * @throws When the window does not show what a number is about.
 */
async function findBadges(page: Page, marks: Scene['marks']): Promise<Badge[]> {
  const badges: Badge[] = []
  for (const [number, mark] of Object.entries(marks)) {
    const [, prefix, name = ''] = /^(?:(above|after):)?(.*)$/.exec(mark) ?? []
    // "Undo" is also in the name of another button, so the whole name comes first.
    const control =
      (await firstSeen(named(page, name, true))) ??
      (await firstSeen(named(page, name)))
    const target = control ?? page.getByText(name, { exact: true }).first()
    // The words of a switch are beside it, and the number goes behind them.
    const isBehindWords = prefix === 'after' && (await isSwitch(control))
    const box = await (
      isBehindWords ? page.getByText(name, { exact: true }).first() : target
    ).boundingBox()
    if (!box) throw new Error(`Nothing to mark for ${name}.`)
    badges.push({
      number,
      box,
      isSmall: await isSmall(control),
      isControl: control !== null && !isBehindWords,
      place: prefix === 'above' || prefix === 'after' ? prefix : 'beside',
    })
  }
  return badges
}

const isSmall = async (control: Locator | null): Promise<boolean> =>
  control !== null &&
  (await control.evaluate((element) =>
    element.matches('[role="switch"], [role="slider"], [type="checkbox"]'),
  ))

const isSwitch = async (control: Locator | null): Promise<boolean> =>
  control !== null &&
  (await control.evaluate((element) =>
    element.matches('[role="switch"], [type="checkbox"]'),
  ))

/** Draws the numbers on the window. Runs inside the browser. */
function drawBadges({
  badges,
  isDark,
}: {
  badges: Badge[]
  isDark: boolean
}): void {
  // A wide window is shown smaller, so its numbers have to be larger.
  const size = window.innerWidth > 600 ? 30 : 20
  const ink = isDark ? '#fafafa' : '#0a0a0a'
  const paper = isDark ? '#0a0a0a' : '#ffffff'
  for (const { number, box, isSmall, isControl, place } of badges) {
    const middle = box.y + box.height / 2 - size / 2
    const isLarge = isControl && !isSmall
    // On the edge of a button or field, above a switch, and beside a text, so that nothing is covered.
    let left = isLarge ? box.x - size / 2 : box.x - size - 3
    let top = isLarge && box.height > 80 ? box.y - size / 2 : middle
    if (place === 'above') {
      left = box.x - 12
      top = box.y - 14
    } else if (place === 'after') {
      left = box.x + box.width + 5
      top = middle
    } else if (isControl && isSmall && box.y > 60) {
      left = box.x + box.width / 2 - size / 2
      top = box.y - size - 2
    }
    const badge = document.createElement('div')
    badge.textContent = number
    Object.assign(badge.style, {
      position: 'fixed',
      zIndex: '2147483647',
      left: `${Math.max(2, left)}px`,
      top: `${Math.max(2, top)}px`,
      width: `${size}px`,
      height: `${size}px`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: '50%',
      font: `600 ${size * 0.6}px/1 -apple-system, system-ui, sans-serif`,
      color: paper,
      background: ink,
      boxShadow: `0 0 0 2px ${paper}`,
    })
    document.body.append(badge)
  }
}

/**
 * Opens a window, does the steps, draws the numbers, and takes the picture.
 * @param browser - A headless browser; every picture gets a context of its own.
 * @param scene - The window and what happens in it.
 * @param colorScheme - The mode of the system.
 * @returns The picture as PNG, at two pixels for each point.
 * @throws When a step or a number has nothing to go to.
 * @example const png = await drawPicture(browser, scene, 'dark')
 */
export async function drawPicture(
  browser: Browser,
  { url, width, height, steps, marks }: Scene,
  colorScheme: 'light' | 'dark',
): Promise<Buffer> {
  const context = await browser.newContext({
    deviceScaleFactor: 2,
    colorScheme,
    reducedMotion: 'reduce',
    viewport: { width, height },
  })
  try {
    // The window of the extension asks Chrome for the open page and CoreLive for the categories.
    await context.addInitScript(installChromeStandIn, {
      page: READ_PAGE,
      category: 'Garden',
    })
    const page = await context.newPage()
    await page.goto(url)
    await page
      .locator('textarea:visible, select:visible, h1:visible, h2:visible')
      .first()
      .waitFor()
    await page.waitForTimeout(500)
    for (const step of steps) {
      await perform(page, url, step)
      await page.waitForTimeout(350)
    }
    await page.waitForTimeout(900)
    await page.evaluate(drawBadges, {
      badges: await findBadges(page, marks),
      isDark: colorScheme === 'dark',
    })
    return await page.screenshot({ caret: 'hide' })
  } finally {
    await context.close()
  }
}
