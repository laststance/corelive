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
  /** The number of each step of the article, with the name of what it is about. */
  marks: Readonly<Record<number, string>>
}

/** A number and the control or text that it points at. */
interface Badge {
  number: string
  box: { x: number; y: number; width: number; height: number }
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

/** Finds what each number is about.
 * @throws When the window does not show it.
 */
async function findBadges(page: Page, marks: Scene['marks']): Promise<Badge[]> {
  const badges: Badge[] = []
  for (const [number, name] of Object.entries(marks)) {
    // "Undo" is also in the name of another button, so the whole name comes first.
    const target =
      (await firstSeen(named(page, name, true))) ??
      (await firstSeen(named(page, name))) ??
      page.getByText(name, { exact: true }).first()
    const box = await target.boundingBox()
    if (!box) throw new Error(`Nothing to mark for ${name}.`)
    badges.push({ number, box })
  }
  return badges
}

/**
 * Draws the numbers on the window. Runs inside the browser.
 *
 * A number stands left of its control when there is room, else on its edge, below, above or behind
 * it. It takes the first place where it covers no text, no icon, no other control and no other number.
 */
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

  /** What is behind an open menu is no obstacle. */
  const isShown = (element: Element): boolean => {
    const { x, y, width, height } = element.getBoundingClientRect()
    const top = document.elementFromPoint(x + width / 2, y + height / 2)
    return (
      element.checkVisibility() &&
      top !== null &&
      (element.contains(top) || top.contains(element))
    )
  }
  /** Letters, icons and the thumbs of sliders, which no number may cover. */
  const taken: DOMRect[] = []
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const { currentNode: text } = texts
    if (!text.textContent?.trim() || !text.parentElement) continue
    if (!isShown(text.parentElement)) continue
    const range = document.createRange()
    range.selectNodeContents(text)
    taken.push(...range.getClientRects())
  }
  for (const picture of document.querySelectorAll(
    'svg, img, [role="slider"], [role="switch"], [type="checkbox"]',
  ))
    if (isShown(picture)) taken.push(picture.getBoundingClientRect())
  /** Their borders are free only for their own number. */
  const controls = [
    ...document.querySelectorAll('button, input, select, textarea'),
  ]
    .filter(isShown)
    .map((control) => control.getBoundingClientRect())

  const overlap = (
    left: number,
    top: number,
    {
      x,
      y,
      width,
      height,
    }: { x: number; y: number; width: number; height: number },
  ): number =>
    Math.max(0, Math.min(left + size, x + width) - Math.max(left, x)) *
    Math.max(0, Math.min(top + size, y + height) - Math.max(top, y))

  for (const { number, box } of badges) {
    const middle = box.y + box.height / 2 - size / 2
    const behind = box.x + box.width
    const places = [
      [box.x - size - 3, middle],
      [box.x - size / 2, middle],
      [box.x - size / 2, box.y - size / 2],
      [box.x - size - 3, box.y - 2],
      [box.x + box.width / 2 - size / 2, box.y + box.height + 2],
      [box.x + box.width / 2 - size / 2, box.y - size - 2],
      [behind + 3, middle],
      [behind - size / 2, middle],
      [behind - size / 2, box.y - size / 2],
    ] as const
    const others = controls.filter(
      (control) =>
        // A control around the target, or the target itself, is where the number belongs.
        !(
          control.x <= box.x + 1 &&
          control.y <= box.y + 1 &&
          control.right >= box.x + box.width - 1 &&
          control.bottom >= box.y + box.height - 1
        ),
    )
    const covered = ([left, top]: readonly [number, number]): number => {
      const isOutside =
        left < 1 ||
        top < 1 ||
        left + size > window.innerWidth - 1 ||
        top + size > window.innerHeight - 1
      return [...taken, ...others].reduce(
        (sum, other) => sum + overlap(left, top, other),
        isOutside ? size * size : 0,
      )
    }
    const [left, top] = places.reduce((best, place) =>
      covered(place) < covered(best) ? place : best,
    )
    const badge = document.createElement('div')
    badge.textContent = number
    Object.assign(badge.style, {
      position: 'fixed',
      zIndex: '2147483647',
      left: `${left}px`,
      top: `${top}px`,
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
    taken.push(badge.getBoundingClientRect())
  }
}

/** Counts the rows that the lower edge of the window, or of a list in it, cuts in two. Runs inside the browser. */
function countCutRows(): number {
  let cut = 0
  /** The lowest line that a person can see of an element. */
  const edgeOf = (element: Element): number => {
    let edge = window.innerHeight
    for (
      let around = element.parentElement;
      // The body scrolls with the window, so its own lower edge is far away or above.
      around && around !== document.body;
      around = around.parentElement
    )
      if (/auto|scroll|hidden/.test(getComputedStyle(around).overflowY))
        edge = Math.min(edge, around.getBoundingClientRect().bottom)
    return edge
  }
  for (const element of document.querySelectorAll(
    'button, input, select, textarea, p, h1, h2, h3, label, span, svg',
  )) {
    if (!element.checkVisibility()) continue
    const { top, bottom, height } = element.getBoundingClientRect()
    const edge = edgeOf(element)
    // A field that fills the window ends with it, and a tall chart may go on below it.
    if (height > 0 && height < 120 && top < edge && bottom > edge + 1) cut += 1
  }
  return cut
}

/** Makes the window lower until its lower edge is between two rows, up to a third of its height. */
async function endBetweenRows(
  page: Page,
  { width, height }: { width: number; height: number },
): Promise<void> {
  for (let lower = height; lower > height * 0.67; lower -= 6) {
    await page.setViewportSize({ width, height: lower })
    if ((await page.evaluate(countCutRows)) === 0) return
  }
  await page.setViewportSize({ width, height })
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
    // tsx wraps named functions in this helper, which the page does not have.
    await context.addInitScript('globalThis.__name = (named) => named')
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
    await endBetweenRows(page, { width, height })
    await page.waitForTimeout(200)
    await page.evaluate(drawBadges, {
      badges: await findBadges(page, marks),
      isDark: colorScheme === 'dark',
    })
    return await page.screenshot({ caret: 'hide' })
  } finally {
    await context.close()
  }
}
