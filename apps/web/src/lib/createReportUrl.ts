import { REPORT_URL } from '@/lib/constants/help'

/** The first parts of the addresses of this site. */
const OUR_FIRST_PARTS: ReadonlySet<string> = new Set([
  '/',
  '/desktop-auth',
  '/download',
  '/help',
  '/home',
  '/login',
  '/login-shell',
  '/oauth',
  '/privacy',
  '/settings',
  '/sign-up',
  '/skill-tree',
])

/** Leaves of an address only what this site has put there itself. Somebody can have pasted anything into the
 * address bar: a name, a token, a finished line. Anything that is no address stays as it is.
 * @example hideDetails('/oauth/4f2a') // => '/oauth/…'
 * @example hideDetails('/hana@example.com') // => 'not shown here, because it can be private'
 */
function hideDetails(fact: string): string {
  if (!fact.startsWith('/')) return fact
  const [, firstPart = '', ...rest] = fact.split('/')
  if (!OUR_FIRST_PARTS.has(`/${firstPart}`))
    return 'not shown here, because it can be private'
  return rest.length > 0 ? `/${firstPart}/…` : fact
}

/**
 * Writes the first half of a report, so that nobody has to know what matters in one.
 *
 * The error pages and the page for a wrong address link to it. Everybody can read a report, so of an address it
 * gets only the first part, and only when that is one of ours.
 * @param title - What happened.
 * @param facts - What helps to find it; a fact that is not known is left out.
 * @returns The address of a new issue on GitHub.
 * @example createReportUrl('A page could not open', { Page: '/home', Code: undefined })
 */
export function createReportUrl(
  title: string,
  facts: Record<string, string | undefined>,
): string {
  const report = new URL(REPORT_URL)
  report.searchParams.set('title', title)
  report.searchParams.set(
    'body',
    [
      ...Object.entries(facts)
        .filter(([, fact]) => fact)
        .map(([name, fact = '']) => `${name}: ${hideDetails(fact)}`),
      '',
      'What I did before:',
    ].join('\n'),
  )
  return report.href
}
