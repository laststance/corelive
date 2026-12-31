import Link from 'next/link'

import { TEXT_LINK_CLASS } from '../../_components/textLink'

/** The last line of a help page: where to go when the answer was not there. */
export function ReportMissing() {
  return (
    <p className="type-small mt-10 border-t pt-6 text-muted-foreground">
      Is something wrong or missing here?{' '}
      <Link href="/help/report-a-problem" className={TEXT_LINK_CLASS}>
        Tell us
      </Link>
      .
    </p>
  )
}
