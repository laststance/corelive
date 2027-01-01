import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect } from 'vitest'

import { test } from './mac'

/** One folder for each published version that changed what is saved; `make.ts` beside them writes them. */
const versions = readdirSync(join(import.meta.dirname, 'older-versions'), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name)

test.for(versions)(
  'an update from CoreLive %s keeps the notes, the finished lines, the categories and the settings',
  async (version, { mac }) => {
    // Arrange
    mac.useDataOf(version)

    // The first start reads the files of the older version, and the second one what it made of them.
    for (const start of ['first', 'second']) {
      // Act
      const app = await mac.openCoreLive()

      // Assert: the note that was open, then the other one
      await expect
        .poll(async () => app.category.innerText(), {
          message: `${start} start`,
        })
        .toBe('Work')
      await expect
        .poll(async () => app.note.inputValue())
        .toBe('- [x] Reply to Ada\nHalf a sent')
      await app.openCategory('General')
      await expect
        .poll(async () => app.note.inputValue())
        .toBe(
          [
            '- [x] Water the plants',
            '- [x] 請求書を送る 📮',
            'Call the dentist',
            '  in the morning',
            '',
            'after an empty line  ',
          ].join('\n'),
        )
      expect(await app.readCategories()).toEqual(['General', 'Work'])
      await expect
        .poll(async () => app.readFinishedLines())
        .toEqual([
          { words: 'Reply to Ada', category: 'Work' },
          { words: '請求書を送る 📮', category: 'General' },
          { words: 'Water the plants', category: 'General' },
        ])

      // Assert: both switches were off before the person turned them on
      await app.pressMenuKey('⌘,')
      for (const name of ['Clear finished lines', 'Keep on top']) {
        const setting = await app.findSwitch(name)
        await expect.poll(async () => setting.isChecked()).toBe(true)
      }
      await app.closeDetails()
      await app.openCategory('Work')
      await app.pressMenuKey('⌘Q')
      await app.hasQuit()
    }
  },
)
