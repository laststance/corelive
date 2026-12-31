import Link from 'next/link'

import { TEXT_LINK_CLASS } from '../../_components/textLink'

/**
 * Says where a help page belongs, with a way back to the start of the help.
 * @param topic - The topic of the page.
 * @example <BackToHelp topic="Write and finish" />
 */
export function BackToHelp({ topic }: { topic: string }) {
  return (
    <p className="type-small text-muted-foreground">
      <Link href="/help" className={TEXT_LINK_CLASS}>
        Help
      </Link>
      <span aria-hidden="true"> / </span>
      {topic}
    </p>
  )
}
