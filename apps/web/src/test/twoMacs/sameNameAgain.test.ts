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
    const madeBefore = await person.categories()
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(madeBefore).toEqual(['General', 'Work'])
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
    await mac.tryAgain()
    await mac.sync()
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
    await mac.tryAgain()
    await mac.sync()
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual(['General', 'Home', 'Work'])
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })

  test('waits on the Mac with its lines while the server refuses the deletion, and arrives after it', async () => {
    // Arrange
    const { person, mac } = await startOffline(async (prepared) => {
      await prepared.createCategory('Books', 'Work')
      await prepared.finish('Old report', 'Work')
    })
    await mac.deleteCategory('Work', 'General')
    // Books would become a main category, and the website has made one with this name.
    await person.createCategory('Books')
    await makeWorkAgain(mac)

    // Act
    mac.connection = 'online'
    await mac.sync()
    await mac.tryAgain()
    await mac.sync()

    // Assert: the writing is here, and its line is not in the old category.
    expect(await mac.note('Work')).toBe(WRITING)
    expect((await mac.syncDetails()).rows).toMatchObject([
      { type: 'delete-blocked' },
      { type: 'digest-mismatch', actions: ['try-again'] },
    ])
    expect(await person.lines()).toMatchObject([{ title: 'Old report' }])

    // Assert: the Mac does not ask again and again.
    const asked = mac.changeRequests
    for (let pass = 0; pass < 10; pass++) await mac.pass()
    expect(mac.changeRequests).toBe(asked)

    // Act: CoreLive is opened again, and the person decides.
    const reopened: TestMac = mac.restart()
    await reopened.renameBlockingChild('Reading')
    await reopened.sync()
    await reopened.tryAgain()
    await reopened.sync()

    // Assert
    expect(await reopened.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual([
      'General',
      'Reading',
      'Books',
      'Work',
    ])
    expect(await person.lines()).toMatchObject([
      { title: 'Old report', category: 'General' },
      { title: 'Report', category: 'Work' },
    ])
    expect((await reopened.syncDetails()).rows).toEqual([])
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
  })
})

describeIfDb('a category that two Macs make with the same name', () => {
  test('is one category when both do it within the same seconds', async () => {
    // Arrange
    const { person, mac } = await startOffline()
    const other = await TestMac.unpack(person)
    macs.push(other)
    await other.sync()
    await mac.createCategory('Home')
    await mac.finish('Call Ada', 'Home')
    await other.createCategory('Home')
    await other.finish('Buy tea', 'Home')

    // Act
    mac.connection = 'online'
    await Promise.all([mac.sync(), other.sync()])

    // Assert
    expect(await person.categories()).toEqual(['General', 'Work', 'Home'])
    expect(await mac.note('Home')).toBe('- [x] Call Ada')
    expect(await other.note('Home')).toBe('- [x] Buy tea')
    expect(await person.lines()).toHaveLength(2)
    expect((await mac.syncDetails()).rows).toEqual([])
    expect((await other.syncDetails()).rows).toEqual([])
  })

  test('is one category when the request of one of them arrives an hour later', async () => {
    // Arrange
    const { person, mac: late } = await startOffline()
    const other = await TestMac.unpack(person)
    macs.push(other)
    await other.sync()
    await late.createCategory('Home')
    await late.finish('Call Ada', 'Home')
    late.connection = 'changes get lost'
    await late.sync()

    // Act
    await other.createCategory('Home')
    await other.finish('Buy tea', 'Home')
    await other.sync()
    await person.ageCategories()
    late.connection = 'online'
    await late.sync()

    // Assert
    expect(await person.categories()).toEqual(['General', 'Work', 'Home'])
    expect(await late.categories()).toEqual(['General', 'Work', 'Home'])
    expect(await late.note('Home')).toBe('- [x] Call Ada')
    expect(await person.lines()).toMatchObject([
      { title: 'Buy tea', category: 'Home' },
      { title: 'Call Ada', category: 'Home' },
    ])
  })

  test('is one category when a new Mac has it with writing before its first sync', async () => {
    // Arrange
    const { person, mac } = await startOffline(async (prepared) => {
      await prepared.createCategory('Books', 'Work')
      await prepared.write('Write the report', 'Work')
    })
    const newMac = await TestMac.unpack(person)
    macs.push(newMac)
    await newMac.createCategory('Work')
    await newMac.write('Call Ada', 'Work')
    await newMac.createCategory('Books', 'Work')
    await newMac.write('Emma', 'Books')

    // Act
    await newMac.sync()
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await person.categories()).toEqual(['General', 'Work', 'Books'])
    expect(await newMac.categories()).toEqual(['General', 'Work', 'Books'])
    expect(await newMac.note('Work')).toBe('Call Ada')
    expect(await newMac.note('Books')).toBe('Emma')
    expect(await mac.note('Work')).toBe('Write the report')
  })
})
