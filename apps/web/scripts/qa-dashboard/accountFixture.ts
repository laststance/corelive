import type { CategoryColor } from '@/server/schemas/category'

/** One made-up category; `parentId` puts it under another one. */
export interface FixtureCategory {
  id: number
  name: string
  color: CategoryColor
  parentId?: number
}

/** One made-up completion: days before today, category, title, and minutes after midnight. */
export type FixtureSession = readonly [
  daysAgo: number,
  categoryId: number,
  title: string,
  minuteOfDay?: number,
]

/** A person with work, home and study, so the lists have two levels and both scripts. */
const FULL_CATEGORIES: FixtureCategory[] = [
  { id: 1, name: 'General', color: 'blue' },
  { id: 2, name: 'Work', color: 'violet' },
  { id: 3, name: 'Client site', color: 'violet', parentId: 2 },
  { id: 4, name: 'Newsletter', color: 'violet', parentId: 2 },
  { id: 5, name: 'Home', color: 'green' },
  { id: 6, name: 'Garden', color: 'green', parentId: 5 },
  { id: 7, name: '勉強', color: 'amber' },
  { id: 8, name: '英語', color: 'amber', parentId: 7 },
  { id: 9, name: 'Health', color: 'rose' },
  { id: 10, name: 'Reading', color: 'orange' },
]

/** Names at the 30-character limit, without spaces, in Japanese and with emoji. */
const LONG_CATEGORIES: FixtureCategory[] = [
  { id: 1, name: 'General', color: 'blue' },
  { id: 2, name: 'Quarterly planning and reviews', color: 'violet' },
  { id: 3, name: 'Wohnungsbaugenossenschaftstage', color: 'rose', parentId: 2 },
  {
    id: 4,
    name: '来年の引っ越しと新しい部屋の片付けと家具選びと書類の準備',
    color: 'green',
  },
  {
    id: 5,
    name: '週末にやると決めた小さな修理とその後の掃除のまとめ',
    color: 'amber',
    parentId: 4,
  },
  { id: 6, name: '🌱 Plants 🪴 on the balcony 🌿', color: 'green' },
]

const FULL_TITLES: Readonly<Record<number, readonly string[]>> = {
  1: [
    'Send the package',
    'Call the bank about the card',
    'Book the train for Friday',
    'Reply to Mia',
    'Back up the photos',
    'Pay the electricity bill',
  ],
  2: [
    'Prepare notes for the Monday meeting',
    'Answer the open mails',
    'Write down what we decided',
    'Clean up the shared folder',
    'Plan next week',
  ],
  3: [
    'Fix the menu on small screens',
    'Move the old pictures to the new server',
    'Test the contact form',
    'Read the feedback from the client',
    'Write the text for the about page',
    'Check the colors in dark mode',
  ],
  4: [
    'Draft the October issue',
    'Pick three links',
    'Proofread the interview',
    'Send the test mail',
  ],
  5: [
    'Fix the kitchen drawer',
    'Take out the paper',
    'Vacuum upstairs',
    'Change the bed sheets',
    'Order new light bulbs',
  ],
  6: ['Water the tomatoes', 'Plant the bulbs', 'Cut the hedge'],
  7: ['数学の復習を一章', '図書館に本を返す', 'ノートを清書する'],
  8: ['英単語を30個', '英語の記事をひとつ読む', '発音の練習を15分'],
  9: ['Walk for 30 minutes', 'Stretch for ten minutes', 'Book the dentist'],
  10: [
    'Read 20 pages',
    'Finish the chapter on rivers',
    'Write down one good sentence',
  ],
}

/** The two categories of {@link FULL_CATEGORIES} that are not in English, for pictures in an English text. */
const ENGLISH_CATEGORIES: FixtureCategory[] = FULL_CATEGORIES.map((category) =>
  category.id === 7
    ? { ...category, name: 'Study' }
    : category.id === 8
      ? { ...category, name: 'Spanish' }
      : category,
)

const ENGLISH_TITLES: Readonly<Record<number, readonly string[]>> = {
  ...FULL_TITLES,
  7: ['Repeat the chapter on angles', 'Return the books', 'Copy the notes'],
  8: ['Learn 30 words', 'Read one article', 'Practice the sounds'],
}

const LONG_TITLES: Readonly<Record<number, readonly string[]>> = {
  1: [
    'Call the bank, ask why the card was refused twice in the same shop on Saturday, write down the name of the person, and send them the photo of the receipt that they asked for last week',
    'https://example.com/a/very/long/address/without/any/space/that/has/to/break/somewhere?reference=0123456789abcdef0123456789abcdef',
  ],
  2: [
    'Read the plan again and mark every line that no longer matches what we agreed on in the spring',
  ],
  3: [
    'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft anrufen',
  ],
  4: [
    '引っ越し業者三社に見積もりを頼んで、金額と日程と段ボールの数をひとつの表にまとめてから家族に送って相談する',
  ],
  5: [
    '玄関のドアの建て付けを直して、ついでに郵便受けの名前も新しいものに貼り替えた',
  ],
  6: [
    '🌻 Repot the sunflower 🌻🌻🌻 and move the small one into the shade 🌤️',
    'مرحبا — water the olive tree',
  ],
}

/**
 * Repeats the same numbers on every start, so two screenshots of one state can be compared.
 * @example const next = createNumbers(7); next() // => a number from 0 up to 1
 */
function createNumbers(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** Categories a day can draw from; work comes up most on weekdays. */
const WEEKDAY_CATEGORIES = [3, 3, 2, 4, 1, 5, 8, 7, 9, 10] as const
const WEEKEND_CATEGORIES = [5, 6, 6, 10, 9, 1, 8] as const

/** A year and eight months, so the year before is there too. */
const DAYS_OF_HISTORY = 600

/**
 * Makes the days of an account with rest days, small days and full days.
 * {@link createAccount} uses it for `?activity=full` and `?activity=long`.
 * @param titles - Titles of each category.
 * @example createYear(FULL_TITLES, new Date())
 */
function createYear(
  titles: Readonly<Record<number, readonly string[]>>,
  now: Date,
): FixtureSession[] {
  const next = createNumbers(20_261_231)
  const sessions: FixtureSession[] = []
  const pick = <Item>(items: readonly Item[]): Item =>
    items[Math.floor(next() * items.length)]!
  for (let daysAgo = 0; daysAgo < DAYS_OF_HISTORY; daysAgo += 1) {
    const day = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - daysAgo,
    )
    const isWeekend = day.getDay() === 0 || day.getDay() === 6
    const chance = next()
    // Today is always filled, because it is what a screen shows first.
    const count =
      daysAgo === 0
        ? 5
        : chance < (isWeekend ? 0.45 : 0.22)
          ? 0
          : chance < 0.62
            ? 1 + Math.floor(next() * 2)
            : chance < 0.94
              ? 3 + Math.floor(next() * 3)
              : 7 + Math.floor(next() * 3)
    const minutes = Array.from(
      { length: count },
      () => 8 * 60 + Math.floor(next() * 13 * 60),
    ).sort((left, right) => right - left)
    // Nobody finishes the same thing twice a day, as long as there is another one.
    const usedTitles = new Set<string>()
    for (const minute of minutes) {
      const known = (
        isWeekend ? WEEKEND_CATEGORIES : WEEKDAY_CATEGORIES
      ).filter((id) => titles[id])
      const categoryId = pick(known)
      const all = titles[categoryId]!
      const unused = all.filter((title) => !usedTitles.has(title))
      const title = pick(unused.length > 0 ? unused : all)
      usedTitles.add(title)
      sessions.push([daysAgo, categoryId, title, minute])
    }
  }
  return sessions
}

/** How many categories and finished lines the largest made-up account has. */
const MANY = { categories: 30, lines: 10_000 }

/** Makes an account with more than anybody has, where every third category is a top one.
 * {@link createAccount} uses it for `?activity=many`.
 * @example createManyLines().sessions.length // => 10000
 */
function createManyLines(): {
  categories: FixtureCategory[]
  sessions: FixtureSession[]
} {
  const next = createNumbers(30)
  const colors: readonly CategoryColor[] = ['blue', 'violet', 'green', 'rose']
  const categories = Array.from({ length: MANY.categories }, (_, index) => {
    const id = index + 1
    const topId = id - (index % 3)
    return {
      id,
      name: id === 1 ? 'General' : `Category ${id}`,
      color: colors[topId % colors.length]!,
      ...(topId === id ? {} : { parentId: topId }),
    }
  })
  const sessions = Array.from(
    { length: MANY.lines },
    (_, index): FixtureSession => [
      // About 14 lines on each day, newest first.
      Math.floor(index / 14),
      1 + Math.floor(next() * MANY.categories),
      `Finished line ${index + 1}`,
      20 * 60 - (index % 14) * 30,
    ],
  )
  return { categories, sessions }
}

/**
 * Makes a whole account for `?activity=full` (a normal year) or `?activity=long` (names at their limits).
 * `homeFixture.tsx` calls it before the first render.
 * @returns The categories and completions, or null when the small default account applies.
 * @example createAccount('full')?.categories.length // => 10
 */
export function createAccount(
  activity: string | null,
): { categories: FixtureCategory[]; sessions: FixtureSession[] } | null {
  if (activity === 'full' || activity === 'no-today')
    return {
      categories: FULL_CATEGORIES,
      sessions: createYear(FULL_TITLES, new Date()),
    }
  if (activity === 'english')
    return {
      categories: ENGLISH_CATEGORIES,
      sessions: createYear(ENGLISH_TITLES, new Date()),
    }
  if (activity === 'long')
    return {
      categories: LONG_CATEGORIES,
      sessions: createYear(LONG_TITLES, new Date()),
    }
  if (activity === 'many') return createManyLines()
  return null
}
