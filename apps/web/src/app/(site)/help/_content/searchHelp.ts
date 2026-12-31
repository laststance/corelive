import { anchorFor } from './anchors'
import { plainText } from './parseInline'
import { REFERENCE_PAGES } from './reference'
import { AGENT_TOOLS } from './reference/agentTools'

import { REFERENCE_SUMMARIES, TOPICS } from '.'

/** One thing that the search can find. */
export interface SearchEntry {
  href: string
  title: string
  /** What it says below the title. */
  detail: string
  /** The heading above it in the results. */
  group: string
  /** The keys that do it. */
  keys?: string
  /** Other words for the same thing. */
  words?: string
}

/** The heading for articles; it stands first when several groups match equally well. */
const ARTICLES_GROUP = 'Questions'

/**
 * Lists everything that the search can find: questions, settings, menu items, buttons and tools.
 *
 * `/help/search.json` serves it, and the search loads it on the first use.
 * @example listSearchEntries()[0] // => { title: 'How do I write my first line?', … }
 */
export function listSearchEntries(): SearchEntry[] {
  return [
    ...TOPICS.flatMap(({ articles }) =>
      articles.map(({ slug, label, question, answer, words = '' }) => ({
        href: `/help/${slug}`,
        title: question,
        detail: plainText(answer),
        group: ARTICLES_GROUP,
        words: `${label} ${words}`,
      })),
    ),
    ...REFERENCE_PAGES.flatMap(({ slug, title, groups }) =>
      groups.flatMap((group) =>
        group.entries.map(
          ({ name, text, keys, also = [], choices = [], words = '' }) => ({
            href: `/help/reference/${slug}#${anchorFor(group.title, name)}`,
            title: name,
            detail: plainText(text),
            group: title,
            ...(keys ? { keys } : {}),
            words: [group.title, words, ...also, ...choices].join(' '),
          }),
        ),
      ),
    ),
    ...AGENT_TOOLS.flatMap(({ title: groupTitle, tools }) =>
      tools.map(({ name, title, text, ask }) => ({
        href: `/help/reference/agent-tools#${name}`,
        title,
        detail: plainText(text),
        group: 'Tools for AI agents',
        words: `${name} ${name.replaceAll('_', ' ')} ${groupTitle} ${ask}`,
      })),
    ),
    {
      href: '/help/reference/keys',
      title: REFERENCE_SUMMARIES.at(-1)!.title,
      detail: 'Every key of CoreLive on one page.',
      group: ARTICLES_GROUP,
      words: 'keyboard shortcuts hotkeys press',
    },
  ]
}
