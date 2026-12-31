import { useMemo, useSyncExternalStore } from 'react'

/** Red, green and blue from 0 to 255. */
type Rgb = readonly [number, number, number]

/** The contrast that WCAG 2.2 AA asks for between text and the surface behind it. */
export const READABLE_CONTRAST = 4.5

/** Gives the light of a color from 0 (black) to 1 (white), as WCAG defines it.
 * @example luminance([255, 255, 255]) // => 1
 */
function luminance(color: Rgb): number {
  const [red, green, blue] = color.map((value) => {
    const share = value / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/**
 * Compares two colors: 1 is the same light, 21 is black on white.
 *
 * {@link EditorTextSettings} warns with it before a color of one's own makes the note hard to read.
 * @example contrastRatio([0, 0, 0], [255, 255, 255]) // => 21
 */
export function contrastRatio(one: Rgb, other: Rgb): number {
  const [darker, lighter] = [luminance(one), luminance(other)].sort(
    (left, right) => left - right,
  ) as [number, number]
  return (lighter + 0.05) / (darker + 0.05)
}

/** Reads a color like "#1a2b3c".
 * @returns Its parts, or null for any other text.
 * @example parseHex('#ff0000') // => [255, 0, 0]
 */
export function parseHex(color: string): Rgb | null {
  const parts = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  if (!parts) return null
  return [parts[1], parts[2], parts[3]].map((part) =>
    Number.parseInt(part ?? '', 16),
  ) as unknown as Rgb
}

/** Writes a color as a field of the type "color" takes it.
 * @example toHex([255, 0, 10]) // => '#ff000a'
 */
export const toHex = (color: Rgb): string =>
  `#${color.map((value) => value.toString(16).padStart(2, '0')).join('')}`

/** The largest step of one channel that nobody sees between two dots of color. */
const SAME_COLOR_STEP = 30

/** Tells whether two colors look alike in a small dot.
 * @example isSameToTheEye([10, 10, 10], [23, 23, 23]) // => true
 */
export function isSameToTheEye(one: Rgb, other: Rgb): boolean {
  return one.every(
    (value, channel) =>
      Math.abs(value - (other[channel] ?? value)) < SAME_COLOR_STEP,
  )
}

/** Turns a color of the theme into sRGB. Themes use oklch, which only the browser can convert; one painted pixel does it.
 * @param token - The name of the CSS variable.
 * @returns The color, or null where nothing can be painted, as in unit tests.
 * @example readThemeColor('--background') // => [10, 10, 10]
 */
function readThemeColor(token: string): Rgb | null {
  const paper = document.createElement('canvas').getContext('2d')
  if (!paper) return null
  paper.fillStyle = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim()
  paper.fillRect(0, 0, 1, 1)
  const [red = 0, green = 0, blue = 0] = paper.getImageData(0, 0, 1, 1).data
  return [red, green, blue]
}

/** Tells when the theme on the page changes, also when the Mac changes between light and dark.
 * @example const stop = subscribeToTheme(() => render())
 */
function subscribeToTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme'],
  })
  return (): void => observer.disconnect()
}
const readThemeName = (): string =>
  `${document.documentElement.className} ${document.documentElement.dataset.theme}`

/**
 * Reads the page, the plain text and the accent of the theme that is on the screen.
 *
 * {@link EditorTextSettings} compares them with the text color of the note, which has the same theme.
 * @returns The colors, or null where nothing can be painted.
 * @example const colors = usePageColors()
 */
export function usePageColors(): Record<
  'page' | 'text' | 'accent',
  Rgb
> | null {
  const theme = useSyncExternalStore(subscribeToTheme, readThemeName)
  return useMemo(() => {
    const page = readThemeColor('--background')
    const text = readThemeColor('--foreground')
    const accent = readThemeColor('--primary')
    return page && text && accent ? { page, text, accent } : null
    // The same tokens have other colors in another theme.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])
}
