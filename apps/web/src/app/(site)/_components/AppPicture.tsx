import Image, { type StaticImageData } from 'next/image'

import { cn } from '@/lib/utils'

/**
 * A picture of the real app in the mode of the page. `apps/desktop/scripts/site-pictures.mjs` and
 * `help-pictures.ts` take the files, at two pixels for each point.
 *
 * Without scripts the page has no `data-theme`, and the system decides about the mode.
 * @param isFramed - Draws the edge of the window. The pictures of the help have it already, with room for numbers around it.
 */
export function AppPicture({
  light,
  dark,
  alt,
  isFramed = true,
  ...size
}: {
  light: StaticImageData
  dark: StaticImageData
  alt: string
  isFramed?: boolean
  width: number
  height: number
}) {
  const frame = cn('h-auto max-w-full', isFramed && 'rounded-xl border')
  return (
    <>
      <Image
        src={light}
        alt={alt}
        {...size}
        className={`${frame} dark:hidden noscript:[@media(prefers-color-scheme:dark)]:hidden`}
      />
      <Image
        src={dark}
        alt={alt}
        {...size}
        className={`${frame} hidden dark:block noscript:[@media(prefers-color-scheme:dark)]:block`}
      />
    </>
  )
}
