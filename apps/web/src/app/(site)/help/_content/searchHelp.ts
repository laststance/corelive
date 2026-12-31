import { anchorFor, anchorOf } from './anchors'
import { plainText } from './parseInline'
import { REFERENCE_PAGES } from './reference'
import { AGENT_TOOLS } from './reference/agentTools'
import { KEY_GROUPS } from './reference/keys'

import { LOOK_IT_UP, REFERENCE_SUMMARIES, textsOf, TOPICS } from '.'

/** One thing that the search can find. */
export interface SearchEntry {
  href: string
  title: string
  /** What it says below the title. */
  detail: string
  /** The heading above it in the results. */
  group: string
  /** The part of the window it stands in, because several parts can have the same name. */
  place?: string
  /** The keys that do it. */
  keys?: string
  /** Other words for the same thing, the best one first. */
  words?: string
  /** Text of the page that finds it too, but counts less, such as the messages it explains. */
  more?: string
}

/** The heading for articles; it stands first when several groups match equally well. */
const ARTICLES_GROUP = 'Questions'

/** The heading for keys that no menu shows. */
const KEYS_GROUP = 'All keys'

/**
 * Lists everything that the search can find: questions, settings, menu items, buttons, keys and tools.
 *
 * `/help/search.json` serves it, and the search loads it on the first use.
 * @example listSearchEntries()[0] // => { title: 'How do I write my first line?', … }
 */
export function listSearchEntries(): SearchEntry[] {
  return [
    ...TOPICS.flatMap(({ articles }) =>
      articles.map((article) => ({
        href: `/help/${article.slug}`,
        title: article.question,
        detail: plainText(article.answer),
        group: ARTICLES_GROUP,
        words: article.words,
        // Every sentence, because people copy a message of a window into a search.
        more: textsOf(article).slice(1).map(plainText).join('\n'),
      })),
    ),
    ...REFERENCE_SUMMARIES.map(({ slug, title, count }) => ({
      href: `/help/reference/${slug}`,
      title,
      detail: `All on one page: ${count}.`,
      group: LOOK_IT_UP,
      words: slug === 'keys' ? 'keyboard shortcuts hotkeys press' : 'list all',
    })),
    ...REFERENCE_PAGES.flatMap(({ slug, title, groups }) =>
      groups.flatMap((group) =>
        group.entries.map((entry) => ({
          href: `/help/reference/${slug}#${anchorOf(group.title, entry)}`,
          title: entry.name,
          detail: plainText(entry.text),
          group: title,
          ...(group.title === entry.name ? {} : { place: group.title }),
          ...(entry.keys ? { keys: entry.keys } : {}),
          words: [
            group.title,
            entry.words ?? '',
            // Names that only a screen reader says find the row too.
            ...(entry.covers ?? []),
            ...(entry.also ?? []),
          ].join(' '),
          more: (entry.choices ?? []).join(', '),
        })),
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
    ...KEY_GROUPS.filter(({ isFromMenus }) => !isFromMenus).flatMap(
      ({ title, entries }) =>
        entries.map(({ keys, text, words = '' }) => ({
          href: `/help/reference/keys#${anchorFor(title, plainText(text))}`,
          title: `${plainText(keys.map((key) => `[[${key}]]`).join(' or '))}: ${plainText(text)}`,
          detail: title,
          group: KEYS_GROUP,
          keys: keys[0]!,
          words,
        })),
    ),
  ]
}
