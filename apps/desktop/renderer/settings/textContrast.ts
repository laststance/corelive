import type { ThemeId } from '@corelive/live-editor/themes'
import { getThemePreview } from '@corelive/live-editor/themes/preview'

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

/** What {@link paint} found out already. */
const painted = new Map<string, Rgb | null>()

/** Turns a color of a theme into sRGB. Themes use oklch, which only the browser can convert; one painted pixel does it.
 * @returns The color, or null where nothing can be painted, as in unit tests.
 * @example paint('oklch(1 0 0)') // => [255, 255, 255]
 */
function paint(color: string): Rgb | null {
  const known = painted.get(color)
  if (known !== undefined) return known
  const paper = document.createElement('canvas').getContext('2d')
  if (!paper) return null
  paper.fillStyle = color
  paper.fillRect(0, 0, 1, 1)
  const [red = 0, green = 0, blue = 0] = paper.getImageData(0, 0, 1, 1).data
  const rgb: Rgb = [red, green, blue]
  painted.set(color, rgb)
  return rgb
}

/**
 * Reads the page, the plain text and the accent of a theme, also of one that is not on the screen.
 *
 * {@link EditorTextSettings} compares them with the text color of the note.
 * @returns The colors, or null where nothing can be painted.
 * @example readThemeColors('harbor-dark')?.page
 */
export function readThemeColors(
  theme: ThemeId,
): Record<'page' | 'text' | 'accent', Rgb> | null {
  const preview = getThemePreview(theme)
  const page = paint(preview.surface)
  const text = paint(preview.text)
  const accent = paint(preview.accent)
  return page && text && accent ? { page, text, accent } : null
}
