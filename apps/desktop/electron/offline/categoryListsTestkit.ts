/**
 * Test support: made-up pairs of category lists, the last one of the website and the one that a Mac wants.
 *
 * Nothing here knows in which order the changes between them have to go. A test sends the Mac's changes to a
 * website, and compares names, places, ids and lines at the end (#412).
 *
 * @module categoryListsTestkit
 */
import type { CategoryColor } from '@corelive/desktop-contract/category'
import type { EditorCategory } from '@corelive/desktop-contract/offline-workspace'
import type {
  LocalCategory,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'

/** A category in both lists, by its index: 1 is General. */
interface Place {
  name: string
  color: CategoryColor
  /** The index of its main category. */
  parent: number | null
}

export interface CategoryLists {
  /** What the website has, and what the Mac knew last. */
  website: Map<number, Place>
  /** What the Mac wants. An index that the website does not have is a new category. */
  wanted: Map<number, Place>
  /** Where the lines of a category go that the Mac does not want any more. */
  deletedInto: Map<number, number>
}

/** Few names, so that they meet all the time. The last two look the same: composed and decomposed. */
const NAMES = ['A', 'B', 'C', 'Caf\u00e9', 'Cafe\u0301']
const COLORS = ['blue', 'green', 'amber'] as const

/** Deterministic numbers, so that a failing seed can be run again (mulberry32). */
export function createRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Whether a list can stand on a website: two levels, and each name once in its place. */
function isPossible(list: Map<number, Place>): boolean {
  const taken = new Set<string>()
  for (const [index, { name, parent }] of list) {
    if (parent !== null) {
      const main = list.get(parent)
      const isMain = main !== undefined && main.parent === null
      const isAlone = ![...list.values()].some((each) => each.parent === index)
      if (!isMain || !isAlone || index === 1) return false
    }
    const key = `${parent} ${name.normalize('NFC')}`
    if (taken.has(key)) return false
    taken.add(key)
  }
  return true
}

/**
 * Makes two lists: up to seven categories on the website, and what a person could have made of them offline.
 *
 * @example const { website, wanted, deletedInto } = makeCategoryLists(7)
 */
export function makeCategoryLists(seed: number): CategoryLists {
  const random = createRandom(seed)
  const pick = <Item>(items: readonly Item[]): Item =>
    items[Math.floor(random() * items.length)]!
  const place = (mains: number[]): Place => ({
    name: pick(NAMES),
    color: pick(COLORS),
    parent: random() < 0.4 ? pick(mains) : null,
  })
  const general: Place = { name: 'General', color: 'blue', parent: null }
  for (;;) {
    const website = new Map<number, Place>([[1, general]])
    const size = 2 + Math.floor(random() * 6)
    for (let index = 2; index <= size; index++) {
      const made = place([...website.keys()])
      // The website keeps the composed letters.
      website.set(index, { ...made, name: made.name.normalize('NFC') })
    }
    const wanted = new Map<number, Place>([[1, general]])
    const deleted: number[] = []
    for (const [index, before] of website) {
      if (index === 1) continue
      const roll = random()
      if (roll < 0.25) deleted.push(index)
      else if (roll < 0.5) wanted.set(index, before)
      else
        wanted.set(index, {
          name: random() < 0.6 ? pick(NAMES) : before.name,
          color: random() < 0.2 ? pick(COLORS) : before.color,
          parent:
            random() < 0.5
              ? before.parent
              : random() < 0.5
                ? null
                : pick([...website.keys()]),
        })
    }
    const added = Math.floor(random() * 4)
    for (let index = size + 1; index <= size + added; index++)
      wanted.set(index, place([...wanted.keys()]))
    if (!isPossible(website) || !isPossible(wanted)) continue
    const deletedInto = new Map(
      deleted.map((index) => [index, pick([...wanted.keys()])]),
    )
    return { website, wanted, deletedInto }
  }
}

/**
 * Lets the Mac also move a category that the website knows into a new main one.
 *
 * It is a step of its own, so that the lists of a seed stay as they are.
 *
 * @returns Null when the lists have no new main category, or nothing that could go into it.
 * @example moveIntoNew(makeCategoryLists(7))?.wanted
 */
export function moveIntoNew(lists: CategoryLists): CategoryLists | null {
  const indexes = [...lists.wanted.keys()]
  const added = indexes.filter((index) => !lists.website.has(index))
  const known = indexes.filter((index) => lists.website.has(index))
  for (const parent of added)
    for (const index of known) {
      const place = { ...lists.wanted.get(index)!, parent }
      const wanted = new Map(lists.wanted).set(index, place)
      if (isPossible(wanted)) return { ...lists, wanted }
    }
  return null
}

/**
 * Whether the changes from one list to the other can go in some order, each one alone and allowed by itself.
 *
 * It knows no rule for the order: it tries all of them. When there is none, as with two categories that swap
 * their places, somebody has to decide.
 *
 * @example hasOrder({ website, wanted, deletedInto }) // => false for a swap of `A / X` and `B / X`
 */
export function hasOrder({ website, wanted }: CategoryLists): boolean {
  const asText = (list: Map<number, Place>): string =>
    JSON.stringify(
      [...list]
        .sort(([one], [other]) => one - other)
        .map(([index, { name, parent }]) => [
          index,
          name.normalize('NFC'),
          parent,
        ]),
    )
  const goal = asText(wanted)
  const seen = new Set<string>()
  const open = [website]
  for (let list = open.pop(); list; list = open.pop()) {
    const text = asText(list)
    if (text === goal) return true
    if (seen.has(text)) continue
    seen.add(text)
    const next: Map<number, Place>[] = []
    for (const [index, place] of list) {
      const target = wanted.get(index)
      if (!target)
        // Its subcategories become main categories.
        next.push(
          new Map(
            [...list]
              .filter(([each]) => each !== index)
              .map(([each, other]) => [
                each,
                other.parent === index ? { ...other, parent: null } : other,
              ]),
          ),
        )
      else
        next.push(
          new Map(list).set(index, { ...place, name: target.name }),
          new Map(list).set(index, { ...place, parent: target.parent }),
        )
    }
    for (const [index, place] of wanted)
      if (!list.has(index)) next.push(new Map(list).set(index, place))
    open.push(...next.filter(isPossible))
  }
  return false
}

/** The list as the website answers it, with the ids that it gave.
 * @example createFakeDashboard(websiteRows(lists.website, (index) => index))
 */
export function websiteRows(
  list: Map<number, Place>,
  serverId: (index: number) => number,
): EditorCategory[] {
  return [...list].map(([index, { name, color, parent }]) => ({
    id: serverId(index),
    name,
    color,
    isDefault: index === 1,
    parentId: parent === null ? null : serverId(parent),
    removed: false,
  }))
}

/** A Mac that has synced the website's list some time ago and has made the wanted one of it offline.
 * @param serverId - The id that the website gave to a category of its list.
 * @example file.initialize(workspaceOf(lists, { accountId, serverId: (index) => index }))
 */
export function workspaceOf(
  { website, wanted, deletedInto }: CategoryLists,
  {
    accountId,
    serverId,
  }: {
    accountId: string
    serverId: (index: number) => number
  },
): OfflineWorkspace {
  const workspace = buildDeviceWorkspace({ boundAccountId: accountId })
  const local = (index: number): string => categoryUuid(index)
  const parentLocalId = ({ parent }: Place): string | null =>
    parent === null ? null : local(parent)
  return {
    ...workspace,
    categories: [...wanted].map(([index, category]): LocalCategory => ({
      id: local(index),
      name: category.name,
      color: category.color,
      isDefault: index === 1,
      parentId: parentLocalId(category),
      removed: false,
      historical: false,
      notesOnly: false,
      file: null,
      fieldRevisions: { name: 1, color: 1, parentLocalId: 1 },
    })),
    drafts: Object.fromEntries(
      [...wanted.keys()].map((index) => [
        local(index),
        {
          revision: 1,
          rows: [{ id: categoryUuid(900 + index), text: `note ${index}` }],
        },
      ]),
    ),
    categoryMoves: Object.fromEntries(
      [...deletedInto].map(([from, into]) => [local(from), local(into)]),
    ),
    binding: {
      ...workspace.binding!,
      serverCategoryIds: Object.fromEntries(
        [...website.keys()].map((index) => [local(index), serverId(index)]),
      ),
      base: Object.fromEntries(
        [...website].map(([index, category]) => [
          local(index),
          {
            name: category.name,
            color: category.color,
            parentLocalId: parentLocalId(category),
          },
        ]),
      ),
    },
  }
}

/**
 * Describes a list so that two of them can be compared: each category with its whole path and color.
 *
 * @example describeList([{ id: 1, name: 'General', color: 'blue', parentId: null }]) // => ['General (blue)']
 */
export function describeList(
  rows: { id: unknown; name: string; color: string; parentId: unknown }[],
): string[] {
  return rows
    .map(({ name, color, parentId }) => {
      const main = rows.find(({ id }) => id === parentId)
      const path = main ? `${main.name} / ${name}` : name
      return `${path.normalize('NFC')} (${color})`
    })
    .sort()
}
