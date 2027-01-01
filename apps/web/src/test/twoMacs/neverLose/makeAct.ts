/**
 * Makes up what the person does next, from what stands on their Macs and on the website at this moment.
 *
 * A library that makes the whole list first would mostly name lines and categories that are not there.
 *
 * @module test/twoMacs/neverLose/makeAct
 */
import type { Act, CategoryAct, Device, MacName, Trouble } from './acts'
import type { Random } from './createRandom'
import { pathOf, type MacSide } from './MacSide'
import type { World } from './World'

/** Few names, so that one is often used again. */
const NAMES = ['Work', 'Home', 'Garden', 'Books']

const WORDS =
  `Tea Rent Milk Report Invoice Garlic Plants Passport Dentist Laundry Recipe Taxes Birthday Slides
  Budget Bicycle Concert Library Postcard Shoes Lamp Ticket Curtain Battery Umbrella Haircut Vaccine Groceries
  Piano Museum Wallet Fridge Candles Blanket Kettle Camera Ladder Mirror Pillow Scarf Teapot Window Basket Brush
  Carpet Drawer Engine Fabric Guitar Hammer`.split(/\s+/)

/** Where a person writes: one Mac, two Macs, a Mac and the website, or all of them. Each sequence has one of these. */
export const PEOPLE: readonly (readonly Device[])[] = [
  ['MacBook'],
  ['MacBook', 'Mac mini'],
  ['MacBook', 'website'],
  ['MacBook', 'Mac mini', 'website'],
]

type MacKind = Exclude<Extract<Act, { on: MacName }>['do'], 'set up'>

/** How often a person does each thing, beside the others. */
const USUAL: Record<MacKind, number> = {
  write: 6,
  change: 1,
  'take out': 1,
  finish: 6,
  undo: 3,
  redo: 2,
  'correct the time': 1,
  'move the line': 2,
  make: 4,
  rename: 3,
  place: 2,
  delete: 3,
  open: 0.5,
  'move the writing': 2,
  'quit and open': 0.5,
  'clear finished lines': 0.5,
  answer: 3,
  sync: 7,
}
const KINDS = Object.keys(USUAL) as MacKind[]

/** What one person likes to do. Somebody who only ever renames and syncs finds other faults than an average. */
type Habits = Record<MacKind, number> & {
  /** How often an act follows right after the one before. */
  haste: number
}

export function makeHabits(random: Random): Habits {
  const entries = KINDS.map((kind) => [
    kind,
    USUAL[kind] * random.pick([0, 1, 1, 3]),
  ])
  return {
    ...(Object.fromEntries(entries) as Record<MacKind, number>),
    // Without these nothing can go wrong.
    write: USUAL.write,
    sync: USUAL.sync,
    haste: random.pick([0, 0, 0.5, 0.9]),
  }
}

/** Picks a kind of act by its weight. */
function pickKind<Kind extends MacKind>(
  habits: Habits,
  kinds: readonly Kind[],
  random: Random,
): Kind {
  const sum = kinds.reduce((total, kind) => total + habits[kind], 0)
  let left = random.next() * sum
  return kinds.find((kind) => (left -= habits[kind]) < 0) ?? kinds[0]!
}

interface Place {
  path: string
  isMain: boolean
  isDefault: boolean
}

/** Makes up a change of a category, on a Mac or on the website. */
function makeCategoryAct(
  kind: CategoryAct['do'],
  places: readonly Place[],
  random: Random,
): CategoryAct | null {
  const mains = places.filter(({ isMain }) => isMain)
  if (kind === 'make')
    return {
      do: 'make',
      name: random.pick(NAMES),
      inside: random.chance(0.25) ? random.pick(mains).path : null,
    }
  const own = places.filter(({ isDefault }) => !isDefault)
  if (!own.length) return null
  const category = random.pick(own).path
  const others = places.filter(({ path }) => path !== category)
  if (kind === 'rename')
    return { do: 'rename', category, to: random.pick(NAMES) }
  if (kind === 'delete')
    return { do: 'delete', category, into: random.pick(others).path }
  const inside = random.chance(0.5)
    ? null
    : random.pick(others.filter(({ isMain }) => isMain)).path
  return { do: 'place', category, inside }
}

const TROUBLES: readonly Trouble[] = [
  'offline',
  'answers get lost',
  'answers get lost',
  'changes get lost',
  'breaks before the lines',
]

/** Makes up an act on a Mac. Null when there is nothing for it there. */
function makeMacAct(
  kind: MacKind,
  side: MacSide,
  world: World,
  random: Random,
): Extract<Act, { on: MacName }> | null {
  const on = side.name
  const { look } = side
  const open = look.categories.filter(({ isDeleted }) => !isDeleted)
  const places = open.map(({ path, parentId, isDefault }) => ({
    path,
    isMain: parentId === null,
    isDefault,
  }))
  const pickWords = (from: readonly { words: string }[]): string | null =>
    from.length ? random.pick(from).words : null
  /** Lets an act with a line stand only when there is such a line. */
  const withWords = <Work extends Act>(
    words: string | null,
    build: (words: string) => Work,
  ): Work | null => (words === null ? null : build(words))

  switch (kind) {
    case 'write':
      return {
        on,
        do: 'write',
        words: freeWords(world),
        in: random.pick(places).path,
      }
    case 'change':
      return withWords(pickWords(look.lines), (words) => ({
        on,
        do: 'change',
        words,
        to: freeWords(world),
      }))
    case 'take out':
      return withWords(pickWords(look.lines), (words) => ({
        on,
        do: 'take out',
        words,
      }))
    case 'finish':
      return withWords(
        pickWords(look.lines.filter(({ isChecked }) => !isChecked)),
        (words) => ({ on, do: 'finish', words }),
      )
    case 'undo':
      return withWords(pickWords(look.finished), (words) => ({
        on,
        do: 'undo',
        words,
      }))
    case 'redo':
      return withWords(side.lastUndone?.title ?? null, (words) => ({
        on,
        do: 'redo',
        words,
      }))
    case 'correct the time':
      return withWords(pickWords(look.finished), (words) => ({
        on,
        do: 'correct the time',
        words,
        daysEarlier: random.pick([1, 3]),
      }))
    case 'move the line':
      return withWords(pickWords(look.finished), (words) => ({
        on,
        do: 'move the line',
        words,
        to: random.pick(places).path,
      }))
    case 'open':
      return { on, do: 'open', category: random.pick(places).path }
    case 'move the writing': {
      const deleted = look.categories.filter(({ isDeleted }) => isDeleted)
      return deleted.length
        ? {
            on,
            do: 'move the writing',
            category: random.pick(deleted).path,
            into: random.pick(places).path,
          }
        : null
    }
    case 'quit and open':
      return { on, do: 'quit and open' }
    case 'clear finished lines':
      return { on, do: 'clear finished lines', isOn: random.chance(0.7) }
    case 'answer':
      return look.questions
        ? { on, do: 'answer', with: random.pick(['the website', 'this Mac']) }
        : null
    case 'sync':
      return random.chance(0.3)
        ? { on, do: 'sync', trouble: random.pick(TROUBLES) }
        : { on, do: 'sync' }
    default: {
      const act = makeCategoryAct(kind, places, random)
      return act && { on, ...act }
    }
  }
}

/** Words that the person has not written anywhere yet. */
function freeWords(world: World): string {
  const count = world.usedWords
  const word = WORDS[count % WORDS.length]!
  return count < WORDS.length ? word : `${word} ${count}`
}

const CATEGORY_KINDS = ['make', 'rename', 'place', 'delete'] as const

/** Makes up an act on the website. */
function makeWebsiteAct(
  world: World,
  habits: Habits,
  random: Random,
): Act | null {
  const { categories } = world.website
  if (!categories.length) return null
  if (world.lastDeletion && random.chance(0.4))
    return { on: 'website', do: 'take the deletion back' }
  const places = categories.map((category) => ({
    path: pathOf(category, categories),
    isMain: category.parentId === null,
    isDefault: category.isDefault,
  }))
  const kind = pickKind(habits, CATEGORY_KINDS, random)
  const act = makeCategoryAct(kind, places, random)
  return act && { on: 'website', ...act }
}

/** Makes up something that the same person does while the answer of the website is on its way. */
function makeMeanwhile(
  side: MacSide,
  world: World,
  habits: Habits,
  random: Random,
) {
  const kinds = KINDS.filter(
    (kind) => kind !== 'sync' && kind !== 'quit and open',
  )
  return makeMacAct(pickKind(habits, kinds, random), side, world, random)
}

/**
 * Makes up the next act.
 * @param devices - Where this person can do something.
 * @returns An act that fits now, although CoreLive can still refuse it.
 */
export function makeAct(
  world: World,
  devices: readonly Device[],
  habits: Habits,
  random: Random,
): Act {
  const act = makeNextAct(world, devices, habits, random)
  return random.chance(habits.haste) ? { ...act, soon: true } : act
}

/** Makes up what comes next, without saying when. */
function makeNextAct(
  world: World,
  devices: readonly Device[],
  habits: Habits,
  random: Random,
): Act {
  for (;;) {
    if (random.chance(0.03))
      return { on: 'everywhere', do: 'wait', days: random.pick([1, 3]) }
    const device = random.pick(devices)
    if (device === 'website') {
      const act = makeWebsiteAct(world, habits, random)
      if (act) return act
      continue
    }
    const side = world.macs.get(device)
    if (!side)
      return {
        on: 'Mac mini',
        do: 'set up',
        as: random.pick(['a new Mac', 'a copy of the MacBook']),
      }
    const act = makeMacAct(pickKind(habits, KINDS, random), side, world, random)
    if (!act) continue
    if (act.do !== 'sync' || act.trouble || random.chance(0.75)) return act
    const meanwhile = makeMeanwhile(side, world, habits, random)
    return meanwhile ? { ...act, meanwhile } : act
  }
}
