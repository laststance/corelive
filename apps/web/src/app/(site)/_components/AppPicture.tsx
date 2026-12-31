import Image, { type StaticImageData } from 'next/image'

/**
 * A picture of the real app in the mode of the page. `apps/desktop/scripts/site-pictures.mjs`
 * takes the files, at two pixels for each point.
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
  const frame = 'h-auto max-w-full rounded-xl border shadow-lg'
  return (
    <>
      <Image
        src={light}
        alt={alt}
        {...size}
        className={`${frame} dark:hidden`}
      />
      <Image
        src={dark}
        alt={alt}
        {...size}
        className={`${frame} hidden dark:block`}
      />
    </>
  )
}
