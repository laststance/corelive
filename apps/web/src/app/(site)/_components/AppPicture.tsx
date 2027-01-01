import Image, { type StaticImageData } from 'next/image'

import { cn } from '@/lib/utils'

import { WINDOW_CLASS } from './windowClass'

/**
 * A picture of the real app in the mode of the page. `apps/desktop/scripts/site-pictures.mjs` and
 * `help-pictures.ts` take the files, at two pixels for each point.
 *
 * Without scripts the page has no `data-theme`, and the system decides about the mode.
 * @param isFramed - Draws the edge and the shadow of the window. The pictures of the help have it already, with room for numbers around it.
 * @param isInFirstView - The browser fetches it before the scripts. Only the one of this mode is loaded, because both stay `lazy`.
 */
export function AppPicture({
  light,
  dark,
  alt,
  isFramed = true,
  isInFirstView = false,
  ...size
}: {
  light: StaticImageData
  dark: StaticImageData
  alt: string
  isFramed?: boolean
  isInFirstView?: boolean
  width: number
  height: number
}) {
  const fetchPriority = isInFirstView ? 'high' : undefined
  const frame = cn('h-auto max-w-full', isFramed && WINDOW_CLASS)
  return (
    <>
      <Image
        src={light}
        alt={alt}
        {...size}
        fetchPriority={fetchPriority}
        className={`${frame} dark:hidden noscript:[@media(prefers-color-scheme:dark)]:hidden`}
      />
      <Image
        src={dark}
        alt={alt}
        {...size}
        fetchPriority={fetchPriority}
        className={`${frame} hidden dark:block noscript:[@media(prefers-color-scheme:dark)]:block`}
      />
    </>
  )
}
