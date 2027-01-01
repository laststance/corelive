import { expect } from 'vitest'

import { test } from './mac'

test.for(['0.36.0', '0.37.0'])(
  'notes that CoreLive %s could not open any more after it had lost the open category are there again',
  async (version, { mac }) => {
    // Arrange
    mac.useDataOf(version)
    mac.loseOpenCategory(['device.json', 'device.recovery.json'])

    // The first start mends the files, and the second one reads what it made of them.
    for (const text of ['Feed the cat', 'Buy tea']) {
      // Act
      const app = await mac.openCoreLive()

      // Assert
      await expect
        .poll(async () => app.category.innerText(), { message: text })
        .toBe('General')
      const note = await app.note.inputValue()
      expect(note).toContain(
        [
          '- [x] Water the plants',
          '- [x] 請求書を送る 📮',
          'Call the dentist',
          '  in the morning',
          '',
          'after an empty line  ',
        ].join('\n'),
      )
      expect(await app.readCategories()).toEqual(['General'])
      await expect
        .poll(async () => app.readFinishedLines())
        .toEqual([
          { words: 'Reply to Ada', category: 'General' },
          { words: '請求書を送る 📮', category: 'General' },
          { words: 'Water the plants', category: 'General' },
        ])

      // Act: the person goes on writing.
      await app.closeDetails()
      await app.note.click()
      await app.press('Meta+ArrowDown')
      await app.type(`\n${text}`)
      await app.quit()
    }

    // Assert
    const app = await mac.openCoreLive()
    await expect
      .poll(async () => app.note.inputValue())
      .toMatch(/after an empty line {2}\nFeed the cat\nBuy tea$/)
  },
)

test('a category that the sync threw away is there again when CoreLive was closed right afterwards', async ({
  mac,
}) => {
  // Arrange: only the current file is from after the sync.
  mac.useDataOf('0.37.0')
  mac.loseOpenCategory(['device.json'])

  // Act
  const app = await mac.openCoreLive()

  // Assert
  await expect.poll(async () => app.category.innerText()).toBe('Work')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Reply to Ada\nHalf a sent')
  expect(await app.readCategories()).toEqual(['General', 'Work'])
  await expect
    .poll(async () => app.readFinishedLines())
    .toContainEqual({ words: 'Reply to Ada', category: 'Work' })
})
