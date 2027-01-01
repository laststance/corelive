import Image, { type StaticImageData } from 'next/image'

import { cn } from '@/lib/utils'

import { WINDOW_CLASS } from './windowClass'

/**
 * A picture of the real app in the mode of the page. `apps/desktop/scripts/site-pictures.mjs` and
 * `help-pictures.ts` take the files, at two pixels or more for each point.
 *
 * Without scripts the page has no `data-theme`, and the system decides about the mode.
 * @param frame - `window` draws the edge and the shadow of a window, and `line` the edge alone. The pictures of the
 * help have their window already, with room for numbers around it, and take `none`.
 * @param isInFirstView - People see it before they scroll, so the browser fetches it with a high priority. Only the
 * one of this mode is loaded, because both stay `lazy`.
 */
export function AppPicture({
  light,
  dark,
  alt,
  frame = 'window',
  isInFirstView = false,
  ...size
}: {
  light: StaticImageData
  dark: StaticImageData
  alt: string
  frame?: 'window' | 'line' | 'none'
  isInFirstView?: boolean
  width: number
  height: number
}) {
  const fetchPriority = isInFirstView ? 'high' : undefined
  const frameClass = cn(
    'h-auto max-w-full',
    frame === 'window' && WINDOW_CLASS,
    frame === 'line' && 'rounded-xl border',
  )
  return (
    <>
      <Image
        src={light}
        alt={alt}
        {...size}
        fetchPriority={fetchPriority}
        className={`${frameClass} dark:hidden noscript:[@media(prefers-color-scheme:dark)]:hidden`}
      />
      <Image
        src={dark}
        alt={alt}
        {...size}
        fetchPriority={fetchPriority}
        className={`${frameClass} hidden dark:block noscript:[@media(prefers-color-scheme:dark)]:block`}
      />
    </>
  )
}
