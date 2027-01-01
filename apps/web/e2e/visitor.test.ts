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
  await page.getByText('1 finished line', { exact: true }).waitFor()
  await expect
    .poll(async () =>
      page
        .getByRole('list', { name: 'Finished today' })
        .getByRole('listitem')
        .allInnerTexts(),
    )
    .toEqual([expect.stringMatching(/^\d+:\d\d [AP]M\nBuy stamps$/)])
})

test('the start page names the newest release, and its button leads to the file', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/')
  await page
    .getByText(/^Version 99\.1\.0 /)
    .first()
    .waitFor()

  const button = page.getByRole('link', { name: 'Download for Mac' }).first()
  // Safari opens no DMG by itself, so the page gives it another address for the ZIP.
  const { address, name } = {
    chromium: {
      address: '/download/mac?file=dmg',
      name: 'CoreLive-99.1.0-arm64.dmg',
    },
    webkit: { address: '/download/mac', name: 'CoreLive-99.1.0-arm64-mac.zip' },
  }[inject('engine')]
  await expect.poll(async () => button.getAttribute('href')).toBe(address)

  // Act
  const [file] = await Promise.all([
    page.waitForRequest(
      (request) => new URL(request.url()).host === 'github.com',
    ),
    button.click(),
  ])

  // Assert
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
  // Real keys, without a look whether the field is there. `fill` is no person: it changes the field before the page
  // gets any event, and then WebKit can handle an answer of the network in the middle of that change, which takes it back.
  // Nobody gets this answer offered before the first letter.
  await page.keyboard.type('hide the icon')
  await page
    .getByRole('option', { name: /^How do I hide the CoreLive icon\?/ })
    .click()

  // Assert
  await page
    .getByRole('heading', {
      name: 'How do I hide the CoreLive icon?',
      level: 1,
    })
    .waitFor()
})

test('the search of the help takes every letter when it opens again while it closes', async ({
  person,
}) => {
  // Arrange: a search with an earlier word
  const page = await person.openSignedOut('/help')
  const field = page.getByRole('combobox')
  await page.getByRole('button', { name: 'Search the help' }).click()
  await page.keyboard.type('undo')

  // Act: without a pause, so that it still fades out
  await page.getByRole('button', { name: 'Close' }).click()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('hide the icon')

  // Assert: nothing is lost, and the earlier word has made room
  await expect.poll(async () => field.inputValue()).toBe('hide the icon')

  // Act and assert: it gives the keyboard back to where it was first
  await page.keyboard.press('Escape')
  await field.waitFor({ state: 'detached' })
  await expect
    .poll(async () =>
      page.evaluate(() => document.activeElement?.textContent?.trim()),
    )
    .toMatch(/^Search the help/)
})
