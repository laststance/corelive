import { expect, inject } from 'vitest'

import { test } from './person'

test('somebody without an account finishes a line in the note of the start page', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/')
  const note = page.getByRole('textbox', { name: 'Note to try' })
  await page.getByText('3 finished lines', { exact: true }).waitFor()

  // Act: a line of their own, finished with the keys of the app
  await note.fill('')
  await note.pressSequentially('Buy stamps')
  await note.press('Meta+Enter')

  // Assert
  await expect.poll(async () => note.inputValue()).toBe('- [x] Buy stamps')
  await expect
    .poll(async () =>
      page
        .getByRole('list', { name: 'Finished today' })
        .getByRole('listitem')
        .allInnerTexts(),
    )
    .toEqual([expect.stringMatching(/^\d+:\d\d [AP]M\nBuy stamps$/)])
})

test('the download button leads to the file of the newest release', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/')

  // Act
  const [file] = await Promise.all([
    page.waitForRequest(
      (request) => new URL(request.url()).host === 'github.com',
    ),
    page.getByRole('link', { name: 'Download for Mac' }).first().click(),
  ])

  // Assert: Safari opens no DMG by itself, so it gets the ZIP
  const name = {
    chromium: 'CoreLive-99.1.0-arm64.dmg',
    webkit: 'CoreLive-99.1.0-arm64-mac.zip',
  }[inject('engine')]
  expect(file.url()).toBe(
    `https://github.com/laststance/corelive/releases/download/v99.1.0/${name}`,
  )
})

test('a search in the help finds the page with the answer', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/help')

  // Act
  await page.getByRole('button', { name: 'Search the help' }).click()
  await page.getByRole('combobox').fill('finished line back')
  await page
    .getByRole('option', { name: /^How do I bring a finished line back\?/ })
    .click()

  // Assert
  await page
    .getByRole('heading', {
      name: 'How do I bring a finished line back?',
      level: 1,
    })
    .waitFor()
})
