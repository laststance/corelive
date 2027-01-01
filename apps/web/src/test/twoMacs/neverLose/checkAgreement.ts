import type { WebsiteLook } from '../Person'

import type { Kinship } from './Kinship'
import { pathOf, type MacSide } from './MacSide'
import { Violation } from './Violation'

/** Writes a finished line as both sides show it. */
function describeLine(
  title: string,
  path: string,
  completedAt: number,
): string {
  return `"${title}" in "${path}" at ${new Date(completedAt).toISOString()}`
}

/**
 * Compares a Mac with the website right after a complete sync.
 *
 * A Mac holds only the lines that were finished on it, so the website can have more. While the Mac asks, or a note
 * waits for "Move writing", the two may differ. Categories with the same name on both sides are one from then on.
 * @throws {@link Violation} at the first difference.
 */
export function checkAgreement(
  side: MacSide,
  website: WebsiteLook,
  kinship: Kinship,
  markOnWebsite: (categoryId: number) => number,
): void {
  const { look, name } = side
  const { categories } = website
  if (look.questions || look.categories.some(({ isDeleted }) => isDeleted))
    return
  const there = new Map(
    categories.map((category) => [category.id, pathOf(category, categories)]),
  )
  const here = new Map(look.categories.map(({ id, path }) => [id, path]))
  const list = (paths: Map<unknown, string>): string =>
    [...paths.values()].toSorted().join(', ')
  if (list(here) !== list(there))
    throw new Violation(
      'all agree',
      `after a complete sync the ${name} has the categories ${list(here)}, and the website has ${list(there)}`,
    )
  for (const [id, path] of there)
    kinship.join(side.markOf(side.find(path)!.id), markOnWebsite(id))

  const counted = new Map(
    website.lines.map(({ id, title, categoryId, completedAt }) => [
      id,
      describeLine(title, there.get(categoryId)!, completedAt),
    ]),
  )
  for (const { id, words, categoryId, completedAt } of look.finished) {
    const mine = describeLine(
      words,
      here.get(categoryId) ?? 'no category',
      completedAt,
    )
    const theirs = counted.get(id) ?? 'no such finished line'
    if (mine !== theirs)
      throw new Violation(
        'all agree',
        `after a complete sync the ${name} has ${mine}, and the website has ${theirs}`,
      )
  }
  for (const [words, { state, recordId }] of side.written)
    if (state === 'open' && recordId && counted.has(recordId))
      throw new Violation(
        'an undone line stays open',
        `"${words}" is open on the ${name}, and the website still counts it after a complete sync`,
      )
}
