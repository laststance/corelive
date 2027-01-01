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
