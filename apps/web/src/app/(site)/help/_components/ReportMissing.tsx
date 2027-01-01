import { withStage } from '@corelive/desktop-contract/release-stage'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { HELP_VERSION } from '../_content/version'

import { FINGER_ROOM_CLASS } from './fingerRoom'

/**
 * The last lines of a help page: where to go when the answer was not there, and which CoreLive it is
 * about. An older one has other buttons, so the pages seem wrong to a person who has it.
 * @param isAboutProblem - The page is about something that does not work, so the line asks about that.
 * @example <ReportMissing isAboutProblem />
 */
export function ReportMissing({
  isAboutProblem = false,
}: {
  isAboutProblem?: boolean
}) {
  return (
    <div>
      <p className="type-body">
        {isAboutProblem
          ? 'Does it still not work?'
          : 'Is something wrong or missing here?'}{' '}
        <Link
          href="/help/report-a-problem"
          className={cn(TEXT_LINK_CLASS, 'pointer-coarse:py-3 inline-block')}
        >
          Tell us
        </Link>
        .
      </p>
      <p className="type-small mt-1 text-muted-foreground">
        These pages are for CoreLive {withStage(HELP_VERSION)} and later. In an
        older one, some names are different.{' '}
        <Link
          href="/help/updates#good-to-know"
          className={cn(TEXT_LINK_CLASS, FINGER_ROOM_CLASS)}
        >
          Which one do I have?
        </Link>
      </p>
    </div>
  )
}
