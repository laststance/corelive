import { TEXT_LINK_CLASS } from '../../_components/textLink'

/** The last line of a help page: where to say that something is wrong or missing. */
export function ReportMissing() {
  return (
    <p className="type-small mt-16 border-t pt-6 text-muted-foreground">
      Is something wrong or missing here?{' '}
      <a
        href="https://github.com/laststance/corelive/issues"
        className={TEXT_LINK_CLASS}
      >
        Tell us
      </a>
      .
    </p>
  )
}
