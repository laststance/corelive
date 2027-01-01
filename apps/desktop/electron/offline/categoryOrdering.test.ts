import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  type OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { expect, onTestFinished, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { deriveChanges } from './categoryChanges'
import {
  describeList,
  hasOrder,
  makeCategoryLists,
  moveIntoNew,
  websiteRows,
  workspaceOf,
  type CategoryLists,
} from './categoryListsTestkit'
import { runPass } from './categorySyncTestkit'
import { categoryUuid } from './deviceWorkspaceFixture'
import { createFakeDashboard } from './fakeDashboard'
import { WorkspaceService } from './WorkspaceService'

const accountId = 'account-a'

/** Syncs a Mac that wants another list than the website has, at most four times.
 * @param before - Changes the files of the Mac before the first sync.
 */
async function syncLists(
  lists: CategoryLists,
  before: (state: OfflineWorkspace) => OfflineWorkspace = (state) => state,
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-ordering-'))
  onTestFinished(async () => rm(directory, { recursive: true }))
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await file.initialize(
    before(workspaceOf(lists, { accountId, serverId: (index) => index })),
  )
  let made = 100
  const service = new WorkspaceService(
    file,
    () => 1_800_000_000_000,
    () => categoryUuid(made++),
  )
  const website = createFakeDashboard(
    websiteRows(lists.website, (index) => index),
  )
  let wasAsked = false
  for (let pass = 0; pass < 4; pass++) {
    await runPass(service, website, accountId)
    wasAsked ||= (await service.syncDetails()).rows.length > 0
  }
  return {
    state: await file.read(),
    website: website.categories(),
    questions: (await service.syncDetails()).rows,
    /** Whether the Mac asked anything after any of the syncs. */
    wasAsked,
  }
}

test('two lists are the same only with the same names, places and colors', () => {
  // Arrange
  const work = { id: 2, name: 'Work', color: 'green', parentId: null }
  const books = { id: 3, name: 'Books', color: 'amber', parentId: 2 }

  // Act
  const described = describeList([books, work])

  // Assert
  expect(described).toEqual(['Work (green)', 'Work / Books (amber)'])
})

const madeUp = Array.from({ length: 300 }, (_, index) => {
  const lists = makeCategoryLists(index + 1)
  return { name: `${index + 1}`, lists, moved: moveIntoNew(lists) }
})

test.for([
  ...madeUp,
  ...madeUp.flatMap(({ name, moved }) =>
    moved ? [{ name: `${name} with a move into a new one`, lists: moved }] : [],
  ),
])(
  'made-up lists $name: the website gets the list of the Mac, or the Mac asks',
  async ({ lists }) => {
    // Act
    const { state, website, questions, wasAsked } = await syncLists(lists)

    // Assert
    const wanted = describeList(websiteRows(lists.wanted, (index) => index))
    expect(describeList(state.categories)).toEqual(wanted)
    if (hasOrder(lists)) expect(wasAsked).toBe(false)
    if (!questions.length) expect(describeList(website)).toEqual(wanted)
    // No note goes into another one.
    for (const index of lists.wanted.keys())
      expect(state.drafts[categoryUuid(index)]?.rows).toMatchObject([
        { text: `note ${index}` },
      ])
    // A category that stays keeps its id on the website, and its lines with it.
    for (const index of lists.website.keys())
      if (lists.wanted.has(index))
        expect(state.binding?.serverCategoryIds[categoryUuid(index)]).toBe(
          index,
        )
  },
)

const general = { name: 'General', color: 'blue', parent: null } as const

/** Writes a list shortly: each name with the index of its main category. */
function list(
  entries: Record<number, [name: string, parent?: number]>,
): CategoryLists['website'] {
  return new Map([
    [1, general],
    ...Object.entries(entries).map(
      ([index, [name, parent]]) =>
        [
          Number(index),
          { name, color: 'blue', parent: parent ?? null },
        ] as const,
    ),
  ])
}

test.for<[string, CategoryLists, string[]]>([
  [
    'a new subcategory goes after its main category has become one (#388)',
    {
      website: list({ 2: ['Home', 1] }),
      wanted: list({ 2: ['Home'], 3: ['Books', 2] }),
      deletedInto: new Map(),
    },
    ['General (blue)', 'Home (blue)', 'Home / Books (blue)'],
  ],
  [
    'a new name goes after the deletion that frees it',
    {
      website: list({ 2: ['Work'], 3: ['Home'] }),
      wanted: list({ 2: ['Home'] }),
      deletedInto: new Map([[3, 1]]),
    },
    ['General (blue)', 'Home (blue)'],
  ],
  [
    'a move goes after its new main category has become one',
    {
      website: list({ 2: ['Work'], 3: ['Home'], 4: ['Team', 3] }),
      wanted: list({ 2: ['Work', 4], 3: ['Home'], 4: ['Team'] }),
      deletedInto: new Map(),
    },
    ['General (blue)', 'Home (blue)', 'Team (blue)', 'Team / Work (blue)'],
  ],
  [
    'a move goes after the deletion that makes its new main category one',
    {
      website: list({ 2: ['Work'], 3: ['Home'], 4: ['Team', 3] }),
      wanted: list({ 2: ['Work', 4], 4: ['Team'] }),
      deletedInto: new Map([[3, 1]]),
    },
    ['General (blue)', 'Team (blue)', 'Team / Work (blue)'],
  ],
  [
    'a subcategory goes into the new category that has the name of its deleted one',
    {
      website: list({ 2: ['Home'], 3: ['A', 2] }),
      wanted: list({ 3: ['A', 4], 4: ['Home'] }),
      deletedInto: new Map([[2, 1]]),
    },
    ['General (blue)', 'Home (blue)', 'Home / A (blue)'],
  ],
  [
    'an old category goes into the new one that takes the place of a deleted one, and frees its own name',
    {
      website: list({ 2: ['Work'], 3: ['Home'] }),
      wanted: list({ 2: ['Work', 4], 4: ['Home'], 5: ['Work'] }),
      deletedInto: new Map([[3, 4]]),
    },
    ['General (blue)', 'Home (blue)', 'Home / Work (blue)', 'Work (blue)'],
  ],
  [
    'of two new ones that wait for each other, the main category goes on as the old one',
    {
      website: list({
        2: ['A', 1],
        3: ['B'],
        4: ['Reading', 3],
        5: ['Reading'],
      }),
      wanted: list({
        4: ['Reading', 7],
        5: ['Reading'],
        6: ['A', 1],
        7: ['B'],
      }),
      deletedInto: new Map([
        [2, 7],
        [3, 6],
      ]),
    },
    [
      'B (blue)',
      'B / Reading (blue)',
      'General (blue)',
      'General / A (blue)',
      'Reading (blue)',
    ],
  ],
  [
    'a deletion waits while it would take the name of a new category that goes with the next sync',
    {
      website: list({ 2: ['Work'], 3: ['Home'], 4: ['Work', 3] }),
      wanted: list({ 2: ['Jobs'], 4: ['Work', 5], 5: ['Work'] }),
      deletedInto: new Map([[3, 1]]),
    },
    ['General (blue)', 'Jobs (blue)', 'Work (blue)', 'Work / Work (blue)'],
  ],
  [
    'a move waits for the deletion of its subcategory into a new one',
    {
      website: list({ 2: ['Work'], 3: ['Reading', 2] }),
      wanted: list({ 2: ['Work', 4], 4: ['Projects'], 5: ['Old', 4] }),
      deletedInto: new Map([[3, 5]]),
    },
    [
      'General (blue)',
      'Projects (blue)',
      'Projects / Old (blue)',
      'Projects / Work (blue)',
    ],
  ],
  [
    'a subcategory comes to the top before its old main category goes into a new one inside it',
    {
      website: list({ 2: ['Projects'], 3: ['Work', 2] }),
      wanted: list({ 3: ['Work'], 4: ['Calls', 3] }),
      deletedInto: new Map([[2, 4]]),
    },
    ['General (blue)', 'Work (blue)', 'Work / Calls (blue)'],
  ],
  [
    'two subcategories trade their names before they come to the top',
    {
      website: list({ 2: ['Projects'], 3: ['B', 2], 4: ['B'], 5: ['A', 2] }),
      wanted: list({ 2: ['Projects'], 3: ['A'], 4: ['B', 3], 5: ['B'] }),
      deletedInto: new Map(),
    },
    [
      'A (blue)',
      'A / B (blue)',
      'B (blue)',
      'General (blue)',
      'Projects (blue)',
    ],
  ],
  [
    'a deletion into a new subcategory is not overtaken by one into a new main category',
    {
      website: list({ 2: ['X'], 3: ['Projects'], 4: ['X', 3] }),
      wanted: list({ 4: ['X'], 5: ['New'], 6: ['Archive', 5] }),
      deletedInto: new Map([
        [2, 6],
        [3, 5],
      ]),
    },
    ['General (blue)', 'New (blue)', 'New / Archive (blue)', 'X (blue)'],
  ],
  [
    'a move out of a category is not overtaken when a new one goes into it',
    {
      website: list({ 2: ['Work', 1] }),
      wanted: list({ 2: ['Home'], 3: ['Home', 1] }),
      deletedInto: new Map(),
    },
    ['General (blue)', 'General / Home (blue)', 'Home (blue)'],
  ],
  [
    'an old category goes into the new one that has its old name (#420)',
    {
      website: list({ 2: ['Work'] }),
      wanted: list({ 2: ['Garden', 3], 3: ['Work'] }),
      deletedInto: new Map(),
    },
    ['General (blue)', 'Work (blue)', 'Work / Garden (blue)'],
  ],
])('%s', async ([, lists, wanted]) => {
  // Act
  const { state, website, wasAsked } = await syncLists(lists)

  // Assert
  expect(describeList(website)).toEqual(wanted)
  expect(describeList(state.categories)).toEqual(wanted)
  expect(wasAsked).toBe(false)
  for (const index of lists.website.keys())
    if (lists.wanted.has(index))
      expect(state.binding?.serverCategoryIds[categoryUuid(index)]).toBe(index)
})

test('a new category that the website would join with a living one of its name stays on the Mac, and the Mac asks', async () => {
  // Arrange: the old Home wants to go inside the new Home. Neither can go first.
  const lists: CategoryLists = {
    website: list({ 2: ['Home'] }),
    wanted: list({ 2: ['Home', 3], 3: ['Home'] }),
    deletedInto: new Map(),
  }

  // Act
  const { state, website, questions } = await syncLists(lists)

  // Assert
  expect(hasOrder(lists)).toBe(false)
  expect(describeList(website)).toEqual(['General (blue)', 'Home (blue)'])
  expect(state.drafts[categoryUuid(2)]?.rows).toMatchObject([
    { text: 'note 2' },
  ])
  expect(state.drafts[categoryUuid(3)]?.rows).toMatchObject([
    { text: 'note 3' },
  ])
  expect(questions).toMatchObject([
    { type: 'name-taken', categoryPath: 'Home', field: 'name' },
  ])
})

test.for<[string, CategoryLists, Record<string, object>, string[]]>([
  [
    'a subcategory that came too early (#388)',
    {
      website: list({ 2: ['Home'] }),
      wanted: list({ 2: ['Home'], 3: ['Books', 2] }),
      deletedInto: new Map(),
    },
    {
      [categoryUuid(3)]: {
        create: {
          kind: 'invalid-parent',
          localValue: `Books\u0000blue\u0000${categoryUuid(2)}`,
          serverValue: null,
        },
      },
    },
    ['General (blue)', 'Home (blue)', 'Home / Books (blue)'],
  ],
  [
    'a name that came before the deletion that freed it',
    {
      website: list({ 2: ['Work'] }),
      wanted: list({ 2: ['Home'] }),
      deletedInto: new Map(),
    },
    {
      [categoryUuid(2)]: {
        name: { kind: 'name-taken', localValue: 'Home', serverValue: 'Work' },
      },
    },
    ['General (blue)', 'Home (blue)'],
  ],
])(
  'what an older version had refused goes up after the update: %s',
  async ([, lists, declined, wanted]) => {
    // Act
    const { website, questions } = await syncLists(lists, (state) =>
      OfflineWorkspaceSchema.parse({
        ...state,
        binding: { ...state.binding, declined },
      }),
    )

    // Assert
    expect(describeList(website)).toEqual(wanted)
    expect(questions).toEqual([])
  },
)

test('made-up lists 431 need a detour that nobody looks for: no note is lost, and the Mac asks', async () => {
  // Arrange: the deleted "Café" frees the top for the other one. But that one gets its new name "C" first, and
  // then its way to the top is taken by the "C" that wants to go inside it.
  const lists = makeCategoryLists(431)

  // Act
  const { state, questions } = await syncLists(lists)

  // Assert
  expect(questions).toMatchObject([
    {
      type: 'name-taken',
      field: 'parentLocalId',
      actions: ['keep-dashboard-value', 'try-again'],
    },
  ])
  for (const index of lists.wanted.keys())
    expect(state.drafts[categoryUuid(index)]?.rows).toMatchObject([
      { text: `note ${index}` },
    ])
})

test('a new category that keeps an old one from moving stays on the Mac, and the move is not undone', async () => {
  // Arrange: "Work" goes into "Archive" when "Reading" has left it, and "Reading" goes into the new "Work".
  const lists: CategoryLists = {
    website: list({ 2: ['Work'], 3: ['Reading', 2], 4: ['Archive'] }),
    wanted: list({
      2: ['Work', 4],
      3: ['Reading', 5],
      4: ['Archive'],
      5: ['Work'],
    }),
    deletedInto: new Map(),
  }

  // Act
  const { state, questions } = await syncLists(lists)

  // Assert
  expect(questions).toMatchObject([
    { type: 'name-taken', categoryPath: 'Work', field: 'name' },
  ])
  expect(describeList(state.categories)).toEqual([
    'Archive (blue)',
    'Archive / Work (blue)',
    'General (blue)',
    'Work (blue)',
    'Work / Reading (blue)',
  ])
  expect(state.drafts[categoryUuid(5)]?.rows).toMatchObject([
    { text: 'note 5' },
  ])
})

test('a move that waits behind a question is not undone', async () => {
  // Arrange: "Team" goes into "Work" when "A" has left it, and "A" goes into the new "Home", which has to ask.
  const lists: CategoryLists = {
    website: list({ 2: ['Home'], 3: ['Team'], 4: ['A', 3], 5: ['Work'] }),
    wanted: list({
      2: ['Home', 6],
      3: ['Team', 5],
      4: ['A', 6],
      5: ['Work'],
      6: ['Home'],
    }),
    deletedInto: new Map(),
  }

  // Act
  const { state, questions } = await syncLists(lists)

  // Assert
  expect(questions).toMatchObject([
    { type: 'name-taken', categoryPath: 'Home', field: 'name' },
  ])
  expect(describeList(state.categories)).toEqual([
    'General (blue)',
    'Home (blue)',
    'Home / A (blue)',
    'Home / Home (blue)',
    'Work (blue)',
    'Work / Team (blue)',
  ])
})

test('a new category goes on as an old one only when the deletion of just that one needs it', async () => {
  // Arrange: "Work" and "Home" both went into the category that is the new "Home" now.
  const lists: CategoryLists = {
    website: list({ 2: ['Work'], 3: ['Home'] }),
    wanted: list({ 4: ['Work'], 5: ['Home'] }),
    deletedInto: new Map([
      [2, 5],
      [3, 5],
    ]),
  }

  // Act
  const { state, website } = await syncLists(lists)

  // Assert: another Mac that still deletes the old "Work" does not reach the new one.
  const serverIds = state.binding!.serverCategoryIds
  expect(describeList(website)).toEqual([
    'General (blue)',
    'Home (blue)',
    'Work (blue)',
  ])
  expect(serverIds[categoryUuid(5)]).toBe(3)
  expect(serverIds[categoryUuid(4)]).not.toBe(2)
})

test('the Mac asks about a ring of more names than the website takes in one change', async () => {
  // Arrange: each of 17 categories gets the name of the next one.
  const names = Array.from({ length: 17 }, (_, index) => `Name ${index}`)
  const withNames = (shift: number): CategoryLists['website'] =>
    list(
      Object.fromEntries(
        names.map((_, index) => [index + 2, [names[(index + shift) % 17]!]]),
      ),
    )

  // Act
  const { questions } = await syncLists({
    website: withNames(0),
    wanted: withNames(1),
    deletedInto: new Map(),
  })

  // Assert
  expect(questions).toHaveLength(17)
  expect(questions[0]).toMatchObject({ type: 'name-taken', field: 'name' })
})

test('finished lines go where the person sent them, also when the Mac has to ask for a name before', async () => {
  // Arrange: "A" went into a new "B", and the old "B" went into a new "A".
  const lists: CategoryLists = {
    website: list({ 2: ['A'], 3: ['B'] }),
    wanted: list({ 3: ['B', 5], 4: ['B'], 5: ['A'] }),
    deletedInto: new Map([[2, 4]]),
  }

  // Act
  const { state, website, questions } = await syncLists(lists)

  // Assert: the lines of "A" would stay in "A" if the new one went on as the old one.
  expect(questions).toMatchObject([
    { type: 'name-taken', categoryPath: 'B', field: 'name' },
  ])
  expect(describeList(website)).toEqual([
    'A (blue)',
    'B (blue)',
    'General (blue)',
  ])
  expect(state.binding?.serverCategoryIds[categoryUuid(5)]).toBeUndefined()
})

test.for([500, 1_000])(
  'a chain of %i names, each the old one of the next category, is ordered long before the files would wait for it',
  { timeout: 60_000 },
  (size) => {
    // Arrange: only the last one can go at first. Without an index of the names, 500 took 20 seconds.
    const withNames = (shift: number): CategoryLists['website'] =>
      list(
        Object.fromEntries(
          Array.from({ length: size - 1 }, (_, index) => [
            index + 2,
            [`Name ${index + shift}`],
          ]),
        ),
      )
    const state = workspaceOf(
      { website: withNames(0), wanted: withNames(1), deletedInto: new Map() },
      { accountId, serverId: (index) => index },
    )
    const start = performance.now()

    // Act
    const changes = deriveChanges(state, state.binding!, () => true)

    // Assert
    expect(changes).toHaveLength(size - 1)
    expect(changes[0]).toMatchObject({
      type: 'rename',
      name: `Name ${size - 1}`,
    })
    expect(performance.now() - start).toBeLessThan(10_000)
  },
)
