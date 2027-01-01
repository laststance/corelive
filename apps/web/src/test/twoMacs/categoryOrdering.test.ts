// @vitest-environment node
/**
 * Made-up pairs of category lists against the real website (#412): what it has, and what a Mac has made of it
 * without a connection. The same lists go to the fake website in `categoryOrdering.test.ts` of the Mac.
 */
import { afterEach, expect, test, vi } from 'vitest'

import { describeIfDb } from '@/server/procedures/describeIfDb'

import {
  describeList,
  hasOrder,
  makeCategoryLists,
  websiteRows,
  workspaceOf,
} from '../../../../desktop/electron/offline/categoryListsTestkit'
import { categoryUuid } from '../../../../desktop/electron/offline/deviceWorkspaceFixture'

import { Person } from './Person'
import { TestMac } from './TestMac'

vi.setConfig({ testTimeout: 120_000 })

const people: Person[] = []
const macs: TestMac[] = []

afterEach(async () => {
  for (const mac of macs.splice(0)) await mac.throwAway()
  for (const person of people.splice(0)) await person.leave()
})

/** The lists that the code before #412 left wrong. */
const WRONG_BEFORE = [
  3, 50, 91, 92, 108, 115, 132, 139, 169, 204, 230, 235, 239, 251, 269, 289,
  292,
]
const OTHERS = Array.from({ length: 13 }, (_, index) => 1001 + index)

describeIfDb('the real website', () => {
  test.for([...WRONG_BEFORE, ...OTHERS])(
    'gets the made-up list %i of the Mac with every line in its category, or the Mac asks',
    async (seed) => {
      // Arrange
      const lists = makeCategoryLists(seed)
      const person = new Person()
      people.push(person)
      const ids = await person.haveCategories(lists.website)
      const mac = await TestMac.unpack(
        person,
        undefined,
        workspaceOf(lists, {
          accountId: person.clerkId,
          serverId: (index) => ids.get(index)!,
        }),
      )
      macs.push(mac)

      // Act
      await mac.sync()

      // Assert
      const wanted = describeList(websiteRows(lists.wanted, (index) => index))
      const state = await mac.read()
      const { rows: questions } = await mac.syncDetails()
      expect(describeList(state.categories)).toEqual(wanted)
      expect(questions.length > 0).toBe(!hasOrder(lists))
      if (questions.length) return
      const website = await person.look()
      expect(describeList(website.categories)).toEqual(wanted)
      const serverIds = state.binding!.serverCategoryIds
      for (const [index, id] of ids)
        if (lists.wanted.has(index))
          expect(serverIds[categoryUuid(index)]).toBe(id)
      // By id, because two categories can have the same name in different places.
      const linePlaces = website.lines
        .map(({ title, categoryId }) => [title, categoryId])
        .sort()
      expect(linePlaces).toEqual(
        [...ids.keys()]
          .map((index) => [
            `line ${index}`,
            serverIds[categoryUuid(lists.deletedInto.get(index) ?? index)],
          ])
          .sort(),
      )
    },
  )
})
