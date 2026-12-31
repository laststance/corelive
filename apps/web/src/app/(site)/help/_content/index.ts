import { anchorFor } from './anchors'
import { TOPICS } from './articles'
import { REFERENCE_PAGES } from './reference'
import { AGENT_TOOLS } from './reference/agentTools'
import type { AgentTool, Article, ReferencePage } from './types'

/** All articles in one list, in the order of the start page. */
export const ARTICLES: readonly Article[] = TOPICS.flatMap(
  ({ articles }) => articles,
)

/** One reference page, as the lists of pages show it. */
export interface ReferenceSummary {
  slug: string
  title: string
  /** What is on the page and how much of it, for example `102 tools`. */
  count: string
}

const countOf = ({ groups, unit }: ReferencePage): string => {
  const count = groups.reduce((sum, { entries }) => sum + entries.length, 0)
  return `${count} ${unit[count === 1 ? 0 : 1]}`
}

export const AGENT_TOOL_LIST: readonly AgentTool[] = AGENT_TOOLS.flatMap(
  ({ tools }) => tools,
)

/** Every key of the menus and of the reference, for the page with all keys. */
export const REFERENCE_SUMMARIES: readonly ReferenceSummary[] = [
  ...REFERENCE_PAGES.map((page) => ({
    slug: page.slug,
    title: page.title,
    count: countOf(page),
  })),
  {
    slug: 'agent-tools',
    title: 'Tools for AI agents',
    count: `${AGENT_TOOL_LIST.length} tools`,
  },
  { slug: 'keys', title: 'All keys', count: 'Keyboard' },
]

/**
 * Lists every address of the help, with the anchors of the reference pages.
 *
 * The sitemap uses the addresses without an anchor, and `check-help.ts` checks links with them.
 * @returns Paths that start with `/help`.
 * @example helpAddresses().includes('/help/undo') // => true
 */
export function helpAddresses(): string[] {
  return [
    '/help',
    ...ARTICLES.map(({ slug }) => `/help/${slug}`),
    ...REFERENCE_SUMMARIES.map(({ slug }) => `/help/reference/${slug}`),
    ...REFERENCE_PAGES.flatMap(({ slug, groups }) =>
      groups.flatMap(({ title, entries }) =>
        entries.map(
          ({ name }) => `/help/reference/${slug}#${anchorFor(title, name)}`,
        ),
      ),
    ),
    ...AGENT_TOOL_LIST.map(({ name }) => `/help/reference/agent-tools#${name}`),
  ]
}
