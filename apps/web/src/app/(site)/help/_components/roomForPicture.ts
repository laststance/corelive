/** A picture up to this width has room on every phone, so it is never drawn smaller. */
const ALWAYS_FITS = 240

/** Tailwind reads these names from the source, so every width of a picture stands here. */
const HIDDEN_FROM: Readonly<Record<number, string>> = {
  334: '@min-[334px]:hidden',
  340: '@min-[340px]:hidden',
  374: '@min-[374px]:hidden',
  480: '@min-[480px]:hidden',
  514: '@min-[514px]:hidden',
  540: '@min-[540px]:hidden',
  548: '@min-[548px]:hidden',
  574: '@min-[574px]:hidden',
  608: '@min-[608px]:hidden',
  812: '@min-[812px]:hidden',
  872: '@min-[872px]:hidden',
  924: '@min-[924px]:hidden',
  1104: '@min-[1104px]:hidden',
}

/**
 * Says when the link to the full size of a picture goes away, because its place has room for all of it.
 *
 * `HelpPicture` puts the class on the link. A picture with a width that is not in the list keeps its
 * link everywhere, and the test of this file fails for it.
 * @param width - The width of the picture in points.
 * @returns The class for the link, or null when the picture needs no link at all.
 * @example linkClassFor(480) // => '@min-[480px]:hidden'
 */
export function linkClassFor(width: number): string | null {
  return width <= ALWAYS_FITS ? null : (HIDDEN_FROM[width] ?? '')
}
