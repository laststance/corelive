// @vitest-environment node
/**
 * A category that somebody deletes, and makes again with the same name before the Mac has synced, keeps its
 * writing (#370). The order that 0.37.0 and older send is in `categorySync.test.ts`.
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

  test('keeps its writing when the answer of the server gets lost and the Mac asks again', async () => {
    // Arrange
    const { person, mac } = await startOffline()
    await mac.deleteCategory('Work', 'General')
    await makeWorkAgain(mac)

    // Act
    mac.connection = 'answers get lost'
    await mac.sync()
    const halfway = await person.categories()
    mac.connection = 'online'
    await mac.sync()

    // Assert: the deletion had arrived, and the new category waited for its answer.
    expect(halfway).toEqual(['General'])
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual(['General', 'Work'])
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })

  test('keeps its writing when a subcategory with the same name moves up in the same request', async () => {
    // Arrange
    const { person, mac } = await startOffline(async (prepared) => {
      await prepared.createCategory('Home')
      await prepared.createCategory('Work', 'Home')
    })

    // Act
    await mac.deleteCategory('Work', 'General')
    await mac.createCategory('Work')
    await mac.deleteCategory('Home / Work', 'Work')
    await mac.deleteCategory('Home', 'General')
    await mac.finish('Report', 'Work')
    await mac.write('Call Ada', 'Work')
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await mac.note('Work')).toBe(WRITING)
    expect(await person.categories()).toEqual(
      expect.arrayContaining(['General', 'Work']),
    )
    expect(await person.lines()).toMatchObject([
      { title: 'Report', category: 'Work' },
    ])
  })
})

describeIfDb(
  'a new category that waits on the Mac until its name is free',
  () => {
    test('stays apart from the old one that got another name', async () => {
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

    test('arrives with its note when the deletion comes with the next request, because one takes 16 changes', async () => {
      // Arrange
      const { person, mac } = await startOffline()

      // Act
      for (let number = 1; number <= 16; number++)
        await mac.createCategory(`Place ${number}`)
      await mac.deleteCategory('Work', 'General')
      await makeWorkAgain(mac)
      mac.connection = 'online'
      await mac.sync()

      // Assert
      expect(await mac.note('Work')).toBe(WRITING)
      expect(await person.categories()).toHaveLength(18)
      expect(await person.lines()).toMatchObject([
        { title: 'Report', category: 'Work' },
      ])
    })

    test('arrives with its note when the old one was deleted into another new category', async () => {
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

    test('arrives with its note after the person has decided about a deletion that the server refused', async () => {
      // Arrange: Books would become a main category, and the website has made one with this name.
      const { person, mac } = await startOffline(async (prepared) => {
        await prepared.createCategory('Books', 'Work')
        await prepared.finish('Old report', 'Work')
      })
      await mac.deleteCategory('Work', 'General')
      await person.createCategory('Books')
      await makeWorkAgain(mac)

      // Act
      mac.connection = 'online'
      await mac.sync()
      const before = await person.lines()
      await mac.renameBlockingChild('Reading')
      await mac.sync()

      // Assert: no new line went into the old category meanwhile.
      expect(before).toMatchObject([{ title: 'Old report' }])
      expect(await mac.note('Work')).toBe(WRITING)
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
      expect((await mac.syncDetails()).rows).toEqual([])
    })

    test('arrives with its note when its predecessor was made, sent without an answer, and deleted again', async () => {
      // Arrange
      const { person, mac } = await startOffline()
      await mac.deleteCategory('Work', 'General')
      mac.connection = 'online'
      await mac.sync()
      await mac.createCategory('Work')
      mac.connection = 'answers get lost'
      await mac.sync()
      mac.connection = 'offline'
      expect(await person.categories()).toEqual(['General', 'Work'])

      // Act
      await mac.createCategory('Archive')
      await mac.deleteCategory('Work', 'Archive')
      await makeWorkAgain(mac)
      mac.connection = 'online'
      await mac.sync()

      // Assert
      expect(await mac.note('Work')).toBe(WRITING)
      expect(await person.categories()).toEqual(['General', 'Archive', 'Work'])
      expect(await person.lines()).toMatchObject([
        { title: 'Report', category: 'Work' },
      ])
    })

    test('lets two others with a subcategory of the same name go away first', async () => {
      // Arrange
      const { person, mac } = await startOffline(async (prepared) => {
        await prepared.createCategory('Home')
        await prepared.createCategory('Work', 'Home')
      })

      // Act
      await mac.deleteCategory('Work', 'General')
      await mac.deleteCategory('Home / Work', 'General')
      await mac.deleteCategory('Home', 'General')
      await makeWorkAgain(mac)
      mac.connection = 'online'
      await mac.sync()

      // Assert
      expect(await mac.note('Work')).toBe(WRITING)
      expect(await person.categories()).toEqual(['General', 'Work'])
      expect((await mac.syncDetails()).rows).toEqual([])
    })
  },
)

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
    await newMac.write('Emma', 'Work / Books')

    // Act
    await newMac.sync()
    mac.connection = 'online'
    await mac.sync()

    // Assert
    expect(await person.categories()).toEqual(['General', 'Work', 'Books'])
    expect(await newMac.categories()).toEqual(['General', 'Work', 'Books'])
    expect(await newMac.note('Work')).toBe('Call Ada')
    expect(await newMac.note('Work / Books')).toBe('Emma')
    expect(await mac.note('Work')).toBe('Write the report')
  })
})
