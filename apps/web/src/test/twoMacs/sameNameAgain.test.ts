// @vitest-environment node
/**
 * A category that somebody deletes or renames, and makes again with the same name before the Mac has synced,
 * keeps its writing (#370). Released Macs send the new category before the deletion.
 */
import { afterEach, expect, test, vi } from 'vitest'

import { describeIfDb } from '@/server/procedures/describeIfDb'

import { Person } from './Person'
import { TestMac } from './TestMac'

// Every command is flushed to the disk, as in the app.
vi.setConfig({ testTimeout: 120_000 })

const people: Person[] = []
const macs: TestMac[] = []

/** A person whose Mac has synced its category Work some time ago and is offline now. */
async function startOffline(
  prepare?: (mac: TestMac) => Promise<void>,
): Promise<{ person: Person; mac: TestMac }> {
  const person = new Person()
  people.push(person)
  const mac = await TestMac.unpack(person)
  macs.push(mac)
  await mac.createCategory('Work')
  await prepare?.(mac)
  await mac.sync()
  await person.ageCategories()
  mac.connection = 'offline'
  return { person, mac }
}

/** Makes the category Work and writes in it. */
async function makeWorkAgain(mac: TestMac): Promise<void> {
  await mac.createCategory('Work')
  await mac.finish('Report', 'Work')
  await mac.write('Call Ada', 'Work')
}

const WRITING = '- [x] Report\nCall Ada'

afterEach(async () => {
  for (const mac of macs.splice(0)) await mac.throwAway()
  for (const person of people.splice(0)) await person.leave()
})

describeIfDb('a category that is made again with the same name', () => {
  test('keeps its writing when the old one was deleted', async () => {
    // Arrange
    const { person, mac } = await startOffline()

    // Act
    await mac.deleteCategory('Work', 'General')
    await makeWorkAgain(mac)
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual(['General', 'Work'])
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })

  test('stays a category of its own when the old one got another name', async () => {
    // Arrange
    const { person, mac } = await startOffline()

    // Act
    await mac.renameCategory('Work', 'Jobs')
    await makeWorkAgain(mac)
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual(['General', 'Jobs', 'Work'])
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })

  test('keeps its writing when the answer of the server gets lost and the Mac asks again', async () => {
    // Arrange
    const { person, mac } = await startOffline()
    await mac.deleteCategory('Work', 'General')
    await makeWorkAgain(mac)

    // Act
    mac.connection = 'answers get lost'
    await mac.sync()
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual(['General', 'Work'])
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })

  test('keeps its writing when the deletion comes with the next request, because one takes 16 changes', async () => {
    // Arrange
    const { person, mac } = await startOffline()

    // Act: 15 more new categories, so the deletion is the 17th change.
    for (let number = 1; number <= 15; number++)
      await mac.createCategory(`Place ${number}`)
    await mac.deleteCategory('Work', 'General')
    await makeWorkAgain(mac)
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toHaveLength(17)
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })

  test('keeps its writing when the old one was deleted into another new category', async () => {
    // Arrange
    const { person, mac } = await startOffline()

    // Act
    await mac.createCategory('Home')
    await mac.deleteCategory('Work', 'Home')
    await makeWorkAgain(mac)
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual(['General', 'Home', 'Work'])
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })

  test('keeps its writing when the server refuses the deletion, and is beside the old one', async () => {
    // Arrange
    const { person, mac } = await startOffline(async (prepared) =>
      prepared.createCategory('Books', 'Work'),
    )
    await mac.deleteCategory('Work', 'General')
    // Books would become a main category, and the website has made one with this name.
    await person.createCategory('Books')

    // Act
    await makeWorkAgain(mac)
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual([
      'General',
      'Work',
      'Books',
      'Books',
      'Work 2',
    ])
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work 2' },
    ])
    expect((await mac.syncDetails()).rows).toMatchObject([
      { type: 'delete-blocked' },
      { type: 'name-taken' },
    ])
  })

  test('keeps its writing when the deletion was refused long ago', async () => {
    // Arrange
    const { person, mac } = await startOffline(async (prepared) =>
      prepared.createCategory('Books', 'Work'),
    )
    await mac.deleteCategory('Work', 'General')
    await person.createCategory('Books')
    mac.connection = 'online'
    await mac.sync()

    // Act
    await makeWorkAgain(mac)
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work 2' },
    ])
  })
})
