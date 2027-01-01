/**
 * Puts numbers around the picture of a window, each with a line to the control that it is about.
 *
 * `drawPicture.ts` calls both functions. The numbers stand outside of the window, so that they cover
 * nothing in it and nobody takes them for a part of CoreLive.
 *
 * @module frameWindow
 */
import type { Browser, Page } from 'playwright-core'

/** Where a control is in its window. */
interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** A number and the control or text that it points at. */
export interface Badge {
  number: string
  box: Box
}

type Side = 'left' | 'right' | 'top' | 'bottom'

/** A number beside the window, with the end of its line on the edge of the control. */
interface Line {
  number: string
  side: Side
  to: { x: number; y: number }
}

/**
 * Finds a side of the window for each number, so that its line crosses no text, no icon and no
 * other control. Runs inside the browser.
 *
 * It takes the shortest line. Where every line crosses something, it takes the one that crosses least.
 */
function planLines({
  badges,
  apart,
}: {
  badges: Badge[]
  apart: number
}): Line[] {
  /** The page, and the trees that the controls of Chrome's own pages keep to themselves. */
  const trees: (Document | ShadowRoot)[] = [document]
  for (const tree of trees)
    for (const element of tree.querySelectorAll('*'))
      if (element.shadowRoot) trees.push(element.shadowRoot)
  /** What is behind an open menu is no obstacle. */
  const isShown = (element: Element): boolean => {
    const { x, y, width, height } = element.getBoundingClientRect()
    const tree = element.getRootNode() as Document | ShadowRoot
    const top = tree.elementFromPoint(x + width / 2, y + height / 2)
    // The pointer goes through the signs of the lines, to the note beside their layer.
    const signs = element.matches('svg')
      ? element.closest('[data-finished-line-checks]')
      : null
    const owner = signs?.parentElement ?? element
    return (
      element.checkVisibility() &&
      top !== null &&
      (owner.contains(top) || top.contains(owner))
    )
  }
  /** What a line should not cross, with how bad that is. A line through a word is the worst. */
  const obstacles: { box: Box; cost: number }[] = []
  for (const tree of trees) {
    const texts = document.createTreeWalker(
      tree instanceof Document ? tree.body : tree,
      NodeFilter.SHOW_TEXT,
    )
    while (texts.nextNode()) {
      const { currentNode: text } = texts
      if (!text.textContent?.trim() || !text.parentElement) continue
      if (!isShown(text.parentElement)) continue
      const range = document.createRange()
      range.selectNodeContents(text)
      for (const box of range.getClientRects())
        obstacles.push({ box, cost: 3000 })
    }
  }
  for (const element of trees.flatMap((tree) => [
    ...(tree instanceof Document ? tree.body : tree).querySelectorAll('*'),
  ])) {
    const box = element.getBoundingClientRect()
    if (!isShown(element)) continue
    // Each cell of the heatmap is a `rect`. A line over a few of them hides less than one over a chart or a word.
    if (element.matches('rect')) obstacles.push({ box, cost: 200 })
    else if (element.matches('svg, img, [role="slider"]'))
      obstacles.push({ box, cost: 1000 })
    // The empty part of a button is only a little in the way.
    else if (element.matches('button, input, select, textarea'))
      obstacles.push({ box, cost: 200 })
  }

  const lines: Line[] = []
  for (const { number, box } of badges) {
    const right = box.x + box.width
    const bottom = box.y + box.height
    const isAround = (other: Box): boolean =>
      other.x <= box.x + 1 &&
      other.y <= box.y + 1 &&
      other.x + other.width >= right - 1 &&
      other.y + other.height >= bottom - 1
    const isInside = (other: Box): boolean =>
      other.x >= box.x - 1 &&
      other.y >= box.y - 1 &&
      other.x + other.width <= right + 1 &&
      other.y + other.height <= bottom + 1
    const others = obstacles.filter(
      ({ box: other }) => !isAround(other) && !isInside(other),
    )
    const along = [0.5, 0.35, 0.65, 0.2, 0.8]
    const candidates = [
      ...along.flatMap((part) => {
        const y = box.y + box.height * part
        return [
          { side: 'left', to: { x: box.x, y }, way: [0, y, box.x, y] },
          {
            side: 'right',
            to: { x: right, y },
            way: [right, y, window.innerWidth, y],
          },
        ] as const
      }),
      ...along.flatMap((part) => {
        const x = box.x + box.width * part
        return [
          { side: 'top', to: { x, y: box.y }, way: [x, 0, x, box.y] },
          {
            side: 'bottom',
            to: { x, y: bottom },
            way: [x, bottom, x, window.innerHeight],
          },
        ] as const
      }),
    ].map(({ side, to, way: [fromX, fromY, toX, toY] }) => {
      const crossed = others
        .filter(
          ({ box: other }) =>
            fromX - 2 < other.x + other.width &&
            toX + 2 > other.x &&
            fromY - 2 < other.y + other.height &&
            toY + 2 > other.y,
        )
        .reduce((sum, { cost }) => sum + cost, 0)
      const position = side === 'left' || side === 'right' ? to.y : to.x
      const isTooClose = lines.some(
        (line) =>
          line.side === side &&
          Math.abs(
            position -
              (side === 'left' || side === 'right' ? line.to.y : line.to.x),
          ) < apart,
      )
      return {
        line: { number, side, to },
        // A line down through the whole window is harder to follow than one from the side.
        cost:
          Math.hypot(toX - fromX, toY - fromY) +
          crossed +
          (isTooClose ? 5000 : 0) +
          (side === 'bottom' ? 40 : 0),
      }
    })
    lines.push(
      candidates.reduce((best, candidate) =>
        candidate.cost < best.cost ? candidate : best,
      ).line,
    )
  }
  return lines
}

/** Finds the lines for the numbers on a window that is open now.
 * @example const lines = await findLines(page, [{ number: '1', box }])
 */
export async function findLines(page: Page, badges: Badge[]): Promise<Line[]> {
  return page.evaluate(planLines, { badges, apart: sizesFor(page).badge + 4 })
}

/** A wide window is shown smaller, so its numbers have to be larger. */
function sizesFor(page: Page): { badge: number; room: number } {
  const isWide = (page.viewportSize()?.width ?? 0) > 600
  return isWide ? { badge: 34, room: 52 } : { badge: 22, room: 34 }
}

/**
 * Draws the frame of a window, and the numbers with their lines around it.
 * @param browser - A headless browser.
 * @param window - The page with the window, for its size.
 * @param picture - The window as PNG, at two pixels for each point.
 * @param lines - What {@link findLines} found.
 * @param colorScheme - The mode of the picture.
 * @returns The picture as PNG. What is outside of the window is transparent, and there is only room
 * on the sides with a number.
 * @example const framed = await frameWindow(browser, page, png, lines, 'light')
 */
export async function frameWindow(
  browser: Browser,
  window: Page,
  picture: Buffer,
  lines: readonly Line[],
  colorScheme: 'light' | 'dark',
): Promise<Buffer> {
  const { width, height } = window.viewportSize()!
  const { badge, room } = sizesFor(window)
  const roomAt = (side: Side): number =>
    lines.some((line) => line.side === side) ? room : 0
  const left = roomAt('left')
  const top = roomAt('top')
  const full = {
    width: left + width + roomAt('right'),
    height: top + height + roomAt('bottom'),
  }
  const [ink, paper, border] =
    colorScheme === 'dark'
      ? ['#fafafa', '#0a0a0a', 'rgb(255 255 255 / 0.16)']
      : ['#0a0a0a', '#ffffff', 'rgb(0 0 0 / 0.12)']
  const drawn = lines.map(({ number, side, to }) => {
    const end = { x: left + to.x, y: top + to.y }
    const start = {
      left: { x: badge / 2, y: end.y },
      right: { x: full.width - badge / 2, y: end.y },
      top: { x: end.x, y: badge / 2 },
      bottom: { x: end.x, y: full.height - badge / 2 },
    }[side]
    return `
      <line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${paper}" stroke-width="4" />
      <line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${ink}" stroke-width="1.5" />
      <circle cx="${end.x}" cy="${end.y}" r="3" fill="${ink}" stroke="${paper}" stroke-width="1" />
      <circle cx="${start.x}" cy="${start.y}" r="${badge / 2}" fill="${ink}" />
      <text x="${start.x}" y="${start.y}" fill="${paper}" font-size="${badge * 0.6}" font-weight="600"
        font-family="-apple-system, system-ui, sans-serif" text-anchor="middle" dominant-baseline="central">${number}</text>`
  })
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: full })
  try {
    await page.setContent(`
      <body style="margin:0;background:transparent">
        <img src="data:image/png;base64,${picture.toString('base64')}" style="position:absolute;box-sizing:border-box;left:${left}px;top:${top}px;width:${width}px;height:${height}px;border-radius:12px" />
        <div style="position:absolute;box-sizing:border-box;left:${left}px;top:${top}px;width:${width}px;height:${height}px;border-radius:12px;border:1px solid ${border}"></div>
        <svg width="${full.width}" height="${full.height}" style="position:absolute">${drawn.join('')}</svg>
      </body>`)
    return await page.screenshot({ omitBackground: true })
  } finally {
    await page.close()
  }
}
