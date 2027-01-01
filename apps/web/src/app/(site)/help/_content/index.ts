import { anchorFor, anchorOf } from './anchors'
import { TOPICS } from './articles'
import { plainText } from './parseInline'
import { REFERENCE_PAGES } from './reference'
import { AGENT_TOOLS } from './reference/agentTools'
import { KEY_GROUPS } from './reference/keys'
import type { AgentTool, Article, ReferencePage, Step } from './types'

export { TOPICS }

/** The topic of all reference pages. */
export const LOOK_IT_UP = 'Reference'

/** The topic of the articles for something that does not work. */
export const PROBLEM_TOPIC = 'Fix a problem'

/** All articles in one list, in the order of the start page. */
export const ARTICLES: readonly Article[] = TOPICS.flatMap(
  ({ articles }) => articles,
)

/**
 * Lists every text of an article, with its marks.
 *
 * The page looks for signs such as ⌘ in them, and `check-help.ts` checks the names in them.
 * @example textsOf(article) // => ['Press **Details**, …', …]
 */
export function textsOf({
  answer,
  before,
  steps = [],
  ways = [],
  worked,
  stuck = [],
  notes = [],
}: Article): string[] {
  const inSteps = (list: readonly Step[]): string[] =>
    list.map((step) => (typeof step === 'string' ? step : step.text))
  return [
    answer,
    ...(before ? [before] : []),
    ...inSteps(steps),
    ...ways.flatMap(
      ({ title, text, steps: inside = [], terms = [], worked: sign }) => [
        title,
        ...(text ? [text] : []),
        ...inSteps(inside),
        ...terms.flatMap(({ name, text: meaning }) => [name, meaning]),
        ...(sign ? [sign] : []),
      ],
    ),
    ...(worked ? [worked] : []),
    ...stuck.flatMap(({ sign, text }) => [sign, text]),
    ...notes,
  ]
}

/**
 * Finds the article that explains a row of the reference in steps.
 *
 * The rows of the reference pages link to it. An article names its rows in `explains`.
 * @param row - The address behind `/help/reference/`.
 * @returns The article, or undefined when no article is about the row.
 * @example stepsFor('mac-settings#daily-lines-daily-lines')?.href // => '/help/daily-lines'
 */
export function stepsFor(
  row: string,
): { href: string; question: string } | undefined {
  const article = ARTICLES.find(({ explains = [] }) => explains.includes(row))
  return (
    article && { href: `/help/${article.slug}`, question: article.question }
  )
}

/** One reference page, as the lists of pages show it. */
interface ReferenceSummary {
  slug: string
  title: string
  /** What a link among questions says, where the title alone would be too short. */
  linkName: string
  /** What is on the page and how much of it, for example `98 tools`. */
  count: string
}

const countOf = ({ groups, unit }: ReferencePage): string => {
  const count = groups.reduce((sum, { entries }) => sum + entries.length, 0)
  return `${count} ${unit[count === 1 ? 0 : 1]}`
}

export const AGENT_TOOL_LIST: readonly AgentTool[] = AGENT_TOOLS.flatMap(
  ({ tools }) => tools,
)

/** The reference pages, in the order of the lists. */
export const REFERENCE_SUMMARIES: readonly ReferenceSummary[] = [
  ...REFERENCE_PAGES.map((page) => ({
    slug: page.slug,
    title: page.title,
    linkName: `All ${page.unit[1]} of ${page.title}`,
    count: countOf(page),
  })),
  {
    slug: 'agent-tools',
    title: 'Tools for AI agents',
    linkName: 'All tools for AI agents',
    count: `${AGENT_TOOL_LIST.length} tools`,
  },
  {
    slug: 'keys',
    title: 'All keys',
    linkName: 'All keys',
    count: `${KEY_GROUPS.reduce((sum, { entries }) => sum + entries.length, 0)} keys`,
  },
]

/**
 * Finds what to call a page in a link to it.
 * @param target - The address behind `/help/`, with or without a row of a reference page.
 * @returns The question of an article, the title of a reference page, or the name of the row.
 * @throws When there is no such page. `pnpm check:help` finds that before a visitor does.
 * @example nameOfPage('reference/mac-settings#appearance-palette') // => 'Palette, in Settings'
 */
export function nameOfPage(target: string): string {
  const article = ARTICLES.find(({ slug }) => slug === target)
  if (article) return article.question
  const [, slug = '', anchor] =
    /^reference\/([^#]+)(?:#(.+))?$/.exec(target) ?? []
  const page = REFERENCE_SUMMARIES.find((candidate) => candidate.slug === slug)
  if (!page) throw new Error(`The help has no page ${target}.`)
  if (anchor === undefined) return page.linkName
  const row = [
    ...KEY_GROUPS.flatMap(({ title, entries }) =>
      entries.map(({ text }) => ({
        page: 'keys',
        name: plainText(text).replace(/\.$/, ''),
        id: anchorFor(title, plainText(text)),
      })),
    ),
    ...AGENT_TOOL_LIST.map(({ name, title }) => ({
      page: 'agent-tools',
      name: title,
      id: name,
    })),
    ...REFERENCE_PAGES.flatMap(({ slug: owner, groups }) =>
      groups.flatMap(({ title, entries }) =>
        entries.map((entry) => ({
          page: owner,
          name: entry.name,
          id: anchorOf(title, entry),
        })),
      ),
    ),
  ].find((candidate) => candidate.page === slug && candidate.id === anchor)
  if (!row) throw new Error(`The help has no row ${target}.`)
  return `${row.name}, in ${page.title}`
}

/**
 * Lists every address of the help, with the anchors of the reference pages and of the parts of an article.
 *
 * The sitemap uses the addresses without an anchor, and `check-help.ts` checks links with them.
 * @returns Paths that start with `/help`.
 * @example helpAddresses().includes('/help/undo') // => true
 */
export function helpAddresses(): string[] {
  return [
    '/help',
    ...ARTICLES.map(({ slug }) => `/help/${slug}`),
    ...ARTICLES.flatMap(({ slug, ways = [] }) =>
      ways.map(({ title }) => `/help/${slug}#${anchorFor(title)}`),
    ),
    ...REFERENCE_SUMMARIES.map(({ slug }) => `/help/reference/${slug}`),
    ...REFERENCE_PAGES.flatMap(({ slug, groups }) =>
      groups.flatMap(({ title, entries }) =>
        entries.map(
          (entry) => `/help/reference/${slug}#${anchorOf(title, entry)}`,
        ),
      ),
    ),
    ...AGENT_TOOL_LIST.map(({ name }) => `/help/reference/agent-tools#${name}`),
    ...KEY_GROUPS.flatMap(({ title, entries }) =>
      entries.map(
        ({ text }) =>
          `/help/reference/keys#${anchorFor(title, plainText(text))}`,
      ),
    ),
  ]
}
