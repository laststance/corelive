import Link from 'next/link'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { anchorFor } from '../_content/anchors'

const LINK_CLASS = cn(
  TEXT_LINK_CLASS,
  'pointer-coarse:inline-block pointer-coarse:py-3',
)

/**
 * Says where a help page belongs, with a way back to the start of the help and to the other questions of its topic.
 * @param topic - The topic of the page.
 * @example <BackToHelp topic="Write and finish" />
 */
export function BackToHelp({ topic }: { topic: string }) {
  return (
    <p className="type-small text-muted-foreground">
      <Link href="/help" className={LINK_CLASS}>
        Help
      </Link>
      <span aria-hidden="true"> / </span>
      <Link href={`/help#${anchorFor(topic)}`} className={LINK_CLASS}>
        {topic}
      </Link>
    </p>
  )
}
