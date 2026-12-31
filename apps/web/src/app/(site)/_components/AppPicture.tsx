import Image, { type StaticImageData } from 'next/image'

/**
 * A picture of the real app in the mode of the page. `apps/desktop/scripts/site-pictures.mjs` and
 * `help-pictures.ts` take the files, at two pixels for each point.
 *
 * Without scripts the page has no `data-theme`, and the system decides about the mode.
 */
export function AppPicture({
  light,
  dark,
  alt,
  ...size
}: {
  light: StaticImageData
  dark: StaticImageData
  alt: string
  width: number
  height: number
}) {
  const frame = 'h-auto max-w-full rounded-xl border'
  return (
    <>
      <Image
        src={light}
        alt={alt}
        {...size}
        className={`${frame} noscript:[@media(prefers-color-scheme:dark)]:hidden dark:hidden`}
      />
      <Image
        src={dark}
        alt={alt}
        {...size}
        className={`${frame} noscript:[@media(prefers-color-scheme:dark)]:block hidden dark:block`}
      />
    </>
  )
}
