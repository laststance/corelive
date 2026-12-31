import Link from 'next/link'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../_components/textLink'

/**
 * The last line of a help page: where to go when the answer was not there.
 * @param isAboutProblem - The page is about something that does not work, so the line asks about that.
 * @example <ReportMissing isAboutProblem />
 */
export function ReportMissing({
  isAboutProblem = false,
}: {
  isAboutProblem?: boolean
}) {
  return (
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
  )
}
