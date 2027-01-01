/**
 * Uses a window of CoreLive in a headless browser as a person would, and takes a picture of it.
 *
 * `help-pictures.ts` calls it for each picture of the help, once in light and once in dark.
 *
 * @module drawPicture
 */
import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Locator,
  Page,
} from 'playwright-core'

import { installChromeStandIn } from '../chromeStandIn.mjs'

import { findLines, frameWindow, type Badge } from './frameWindow'
import { pictureTime } from './pictureTime.mjs'

/** One thing that a person does in the window. */
export type WindowStep =
  | { type: string }
  | { press: string }
  | { click: string }
  /** The last one with this name, when the button above the note has it too. */
  | { clickLast: string }
  | { fill: string; with: string }
  | { choose: string }
  /** Scrolls until this text is at the top, with some space above it. */
  | { show: string; below: number }
  /** Waits until something goes away by itself. */
  | { wait: number }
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
   * The number of each step of the article, with the name of what it is about. `field:` and
   * `section:` tell a field from the section of Settings that has the same name, `title:` is a text
   * and no control, `text:` is the beginning of a text that goes on, and `line:` a line of the note.
   */
  marks: Readonly<Record<number, string>>
}

/** The page that the extension adds, in place of the one that is open in Chrome. */
const READ_PAGE = {
  title: 'How to repot a fern',
  url: 'https://example.com/ferns',
}

/** Every control that has a name, whatever it is. */
const named = (page: Page, name: string, exact = false): Locator =>
  (
    [
      'combobox',
      'option',
      'textbox',
      'searchbox',
      'switch',
      'checkbox',
      'slider',
    ] as const
  )
    .map((role) => page.getByRole(role, { name, exact }))
    .reduce(
      (all, each) => all.or(each),
      page.getByRole('button', { name, exact }),
    )

/** Finds the first match that a person can see. Rows can be scrolled away, and still be in the page. */
async function firstSeen(matches: Locator): Promise<Locator | null> {
  for (const match of await matches.all()) {
    const isSeen = await match.evaluate((element) => {
      const box = element.getBoundingClientRect()
      // The page of Chrome keeps its controls in trees of their own, and each one knows only its own.
      const inFront = (
        element.getRootNode() as Document | ShadowRoot
      ).elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return (
        inFront !== null &&
        (inFront.contains(element) || element.contains(inFront))
      )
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
  else if ('wait' in step) await page.waitForTimeout(step.wait)
  else if ('click' in step) {
    const control = named(page, step.click)
    // A part that opens, such as the steps for Chrome, has no role in the browser.
    await (
      (await control.count()) > 0
        ? control
        : page.getByText(step.click, { exact: true })
    )
      .first()
      .click()
  } else if ('clickLast' in step)
    await named(page, step.clickLast).last().click()
  else if ('fill' in step)
    await page
      .getByRole('textbox', { name: step.fill })
      .or(page.getByRole('searchbox', { name: step.fill }))
      .fill(step.with)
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

/** Finds a line of the note, which is one large field, so a line has no element of its own.
 * @throws When the note does not have the line.
 */
async function findLine(page: Page, line: string): Promise<Badge['box']> {
  const box = await page
    .getByRole('textbox', { name: 'Write one thing' })
    .evaluate((element, wanted) => {
      const field = element as HTMLTextAreaElement
      const row = field.value
        .split('\n')
        .findIndex((each) => each.endsWith(wanted))
      if (row < 0) return null
      const { lineHeight, paddingTop, paddingLeft, font } =
        getComputedStyle(field)
      const { x, y } = field.getBoundingClientRect()
      const pen = document.createElement('canvas').getContext('2d')!
      pen.font = font
      const height = Number.parseFloat(lineHeight)
      return {
        x: x + Number.parseFloat(paddingLeft) - 6,
        y: y + Number.parseFloat(paddingTop) + row * height - field.scrollTop,
        width: pen.measureText(field.value.split('\n')[row]!).width + 12,
        height,
      }
    }, line)
  if (!box) throw new Error(`The note has no line ${line}.`)
  return box
}

/** Finds what each number is about.
 * @throws When the window does not show it.
 */
async function findBadges(page: Page, marks: Scene['marks']): Promise<Badge[]> {
  const badges: Badge[] = []
  for (const [number, name] of Object.entries(marks)) {
    // A section on the left can have the same name as the field in it.
    const [, kind, own] =
      /^(field|section|title|text|line):(.+)$/.exec(name) ?? []
    // "Undo" is also in the name of another button, so the whole name comes first.
    if (kind === 'line') {
      badges.push({ number, box: await findLine(page, own!) })
      continue
    }
    const isText = kind === 'text' || kind === 'title'
    const control = isText
      ? null
      : ((kind === 'field'
          ? page.getByRole('textbox', { name: own! })
          : null) ??
        // The link to the help has the name of the section too.
        (kind === 'section'
          ? page.getByRole('navigation').getByRole('button', { name: own! })
          : null) ??
        (await firstSeen(named(page, name, true))) ??
        (await firstSeen(named(page, name))))
    const target =
      control ?? page.getByText(own ?? name, { exact: kind !== 'text' }).first()
    const found = await target.boundingBox()
    if (!found) throw new Error(`Nothing to mark for ${name}.`)
    // A title has no edge of its own, so the line ends a little before its first letter.
    const space = control ? 0 : 6
    badges.push({
      number,
      box: {
        x: found.x - space,
        y: found.y - space,
        width: found.width + 2 * space,
        height: found.height + 2 * space,
      },
    })
  }
  return badges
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
 * Opens a window, does the steps, takes the picture, and puts the numbers around it.
 * @param browser - A headless browser; every picture gets a context of its own.
 * @param scene - The window and what happens in it.
 * @param colorScheme - The mode of the system.
 * @param openChrome - Opens Chrome itself, for a picture of one of its own pages.
 * @returns The picture as PNG, at two pixels for each point.
 * @throws When a step or a number has nothing to go to.
 * @example const png = await drawPicture(browser, scene, 'dark')
 */
export async function drawPicture(
  browser: Browser,
  { url, width, height, steps, marks }: Scene,
  colorScheme: 'light' | 'dark',
  openChrome?: (options: BrowserContextOptions) => Promise<BrowserContext>,
): Promise<Buffer> {
  const options: BrowserContextOptions = {
    deviceScaleFactor: 2,
    colorScheme,
    reducedMotion: 'reduce',
    viewport: { width, height },
  }
  const context = openChrome
    ? await openChrome(options)
    : await browser.newContext(options)
  try {
    if (!openChrome) {
      // The window of the extension asks Chrome for the open page and CoreLive for the categories.
      await context.addInitScript(installChromeStandIn, {
        page: READ_PAGE,
        category: 'Garden',
      })
      // The clock goes on, because messages go away after some seconds.
      await context.clock.install({ time: pictureTime() })
    }
    // tsx wraps named functions in this helper, which the page does not have.
    await context.addInitScript('globalThis.__name = (named) => named')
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
    const lines = await findLines(page, await findBadges(page, marks))
    return await frameWindow(
      browser,
      page,
      await page.screenshot({ caret: 'hide' }),
      lines,
      colorScheme,
    )
  } finally {
    await context.close()
  }
}
