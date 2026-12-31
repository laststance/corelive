import type { ComponentProps } from 'react'

type ImageProps = Omit<ComponentProps<'img'>, 'src'> & {
  /** An address, or the file that Vite turned into one. */
  src: string | { src: string }
  priority?: boolean
}

/**
 * Stands in for `next/image`, which needs the server of Next.js to make its pictures.
 * The isolated Dashboard draws the file itself. `qa-dashboard.ts` puts it in the place of the package.
 * @example <Image src={appIcon} alt="" width={28} height={28} />
 */
export default function Image({ src, alt, priority: _, ...props }: ImageProps) {
  return (
    <img {...props} src={typeof src === 'string' ? src : src.src} alt={alt} />
  )
}
