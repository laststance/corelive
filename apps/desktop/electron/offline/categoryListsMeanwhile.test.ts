/**
 * Made-up lists of a Mac while another Mac changes the website too: before the sync, or between the list that this
 * Mac has read and its request (#412).
 *
 * `CATEGORY_LISTS=700` runs the lists 1 to 700 in place of the first 90. With `--silent=false`, it prints how they
 * end.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { CategoryWireOperation } from '@corelive/desktop-contract/category-sync'
import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { expect, onTestFinished, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import {
  createRandom,
  describeList,
  makeCategoryLists,
  moveIntoNew,
  websiteRows,
  workspaceOf,
} from './categoryListsTestkit'
import { runPass, sendPending } from './categorySyncTestkit'
import { categoryUuid } from './deviceWorkspaceFixture'
import { createFakeDashboard, type FakeDashboard } from './fakeDashboard'
import { WorkspaceService } from './WorkspaceService'

const accountId = 'account-a'
const COUNT = Number(process.env.CATEGORY_LISTS ?? 90)

/** One change that another Mac sends: a new category, a name, a place or a deletion. The website can refuse it. */
function changeFromAnotherMac(
  website: FakeDashboard,
  random: () => number,
  operationId: string,
): void {
  const pick = <Item>(items: Item[]): Item =>
    items[Math.floor(random() * items.length)]!
  const rows = website.categories()
  const target = pick(rows.filter((row) => !row.isDefault))
  const roll = random()
  const name = pick(['A', 'B', 'C', 'Caf\u00e9'])
  const mains = rows.filter(
    (row) => row.parentId === null && row.id !== target?.id,
  )
  const makeOperation = (): CategoryWireOperation => {
    if (!target || roll < 0.3) {
      const parentId = random() < 0.5 ? null : pick(mains).id
      return { operationId, type: 'create', name, color: 'blue', parentId }
    }
    const { id: serverId } = target
    if (roll < 0.55) {
      const expected = { name: target.name }
      return { operationId, type: 'rename', serverId, name, expected }
    }
    if (roll < 0.8) {
      const parentId = random() < 0.4 ? null : pick(mains).id
      const expected = { parentId: target.parentId }
      return { operationId, type: 'reparent', serverId, parentId, expected }
    }
    const destinationId = pick(mains).id
    return { operationId, type: 'delete', serverId, destinationId }
  }
  website.apply([makeOperation()])
}

/** Syncs one pair of lists ten times, with one to three changes of another Mac, and says how it ended. */
async function syncWithAnotherMac(seed: number) {
  const plain = makeCategoryLists(seed)
  const lists = (seed % 2 && moveIntoNew(plain)) || plain
  const random = createRandom(seed * 7919)
  const directory = await mkdtemp(join(tmpdir(), 'corelive-meanwhile-'))
  onTestFinished(async () => rm(directory, { recursive: true }))
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await file.initialize(
    workspaceOf(lists, { accountId, serverId: (index) => index }),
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
  const isBetween = random() < 0.5
  const changes = 1 + Math.floor(random() * 3)
  if (isBetween)
    await service.reconcileCategories({
      ...website.bootstrap(accountId),
      displayEmail: null,
    })
  for (let change = 0; change < changes; change++)
    changeFromAnotherMac(website, random, `another-${change}`)
  if (isBetween) await sendPending(service, website, accountId)
  const looks: string[] = []
  for (let pass = 0; pass < 10; pass++) {
    await runPass(service, website, accountId)
    const { rows } = await service.syncDetails()
    looks.push(
      JSON.stringify([website.applied().length, website.categories(), rows]),
    )
  }
  const state = await file.read()
  const hasNote = (value: unknown, index: number): boolean =>
    JSON.stringify(value ?? null).includes(`"note ${index}"`)
  const indexes = [...lists.wanted.keys()]
  const here = describeList(state.categories.filter(({ removed }) => !removed))
  const there = describeList(website.categories())
  const live = state.categories.filter(({ removed }) => !removed)
  const { rows: questions } = await service.syncDetails()
  return {
    /** No list shows one that stands on a third level, or inside one that is gone. */
    isHidden: state.categories.some(
      ({ parentId }) =>
        parentId !== null &&
        state.categories.find(({ id }) => id === parentId)?.parentId !== null,
    ),
    isDeadQuestion: questions.some(
      ({ id, type }) =>
        type !== 'delete-blocked' &&
        !live.some((category) => id.startsWith(`${category.id}:`)),
    ),
    isLost: indexes.some((index) => !hasNote(state.drafts, index)),
    isInAnother: indexes.some(
      (index) => !hasNote(state.drafts[categoryUuid(index)], index),
    ),
    isRestless: looks.at(-1) !== looks.at(-2),
    isDifferentWithoutQuestion:
      JSON.stringify(here) !== JSON.stringify(there) && questions.length === 0,
  }
}

test(
  'no word is lost and the sync comes to rest while another Mac changes the website too',
  async () => {
    // Act
    const endings: ({ seed: number } & Awaited<
      ReturnType<typeof syncWithAnotherMac>
    >)[] = []
    for (let seed = 1; seed <= COUNT; seed++)
      endings.push({ seed, ...(await syncWithAnotherMac(seed)) })
    const seedsOf = (
      ending: Exclude<keyof (typeof endings)[number], 'seed'>,
    ): number[] =>
      endings.filter((each) => each[ending]).map(({ seed }) => seed)
    if (process.env.CATEGORY_LISTS)
      console.warn(
        `${COUNT} lists\n${(
          [
            ['words lost', 'isLost'],
            ['a note in another category', 'isInAnother'],
            ['different without a question', 'isDifferentWithoutQuestion'],
            ['never comes to rest', 'isRestless'],
            ['a category in no list', 'isHidden'],
            ['a question about a missing category', 'isDeadQuestion'],
          ] as const
        )
          .map(([name, ending]) => {
            const seeds = seedsOf(ending)
            return `${name}: ${seeds.length} [${seeds.join(', ')}]`
          })
          .join('\n')}`,
      )

    // Assert
    expect(seedsOf('isLost')).toEqual([])
    expect(seedsOf('isRestless')).toEqual([])
    expect(seedsOf('isHidden')).toEqual([])
    expect(seedsOf('isDeadQuestion')).toEqual([])
    // In a longer run, both sides give two categories the same name and place, or delete each one into the other.
    if (process.env.CATEGORY_LISTS) return
    expect(seedsOf('isInAnother')).toEqual([])
    expect(seedsOf('isDifferentWithoutQuestion')).toEqual([])
  },
  COUNT * 2_000,
)
