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

test.for([
  [1440, 900],
  [430, 932],
] as const)(
  'somebody with a window of %i by %i can download and finish a line without scrolling',
  async ([width, height], { person }) => {
    // Arrange
    const page = await person.openSignedOut('/')

    // Act
    await page.setViewportSize({ width, height })

    // Assert
    for (const control of [
      page.getByRole('link', { name: 'Download for Mac' }).first(),
      page.getByRole('button', { name: /^Finish the line/ }),
    ]) {
      const place = await control.boundingBox()
      expect(place!.y + place!.height).toBeLessThanOrEqual(height)
    }
  },
)

test('on a narrow screen, a pressed button finishes the line and stays where it was pressed', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.scrollTo(0, 300))

  // Act
  await page.getByRole('button', { name: /^Finish the line/ }).click()
  await page.getByText('4 finished lines', { exact: true }).waitFor()

  // Assert
  expect(await page.evaluate(() => window.scrollY)).toBe(300)
})

test('the list of today scrolls to the newest finished line', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/')
  const note = page.getByRole('textbox', { name: 'Note to try' })
  await note.fill('')

  // Act
  for (const line of ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']) {
    await note.pressSequentially(line)
    await note.press('Meta+Enter')
    await note.press('Enter')
  }

  // Assert
  const list = page.getByRole('list', { name: 'Finished today' })
  const room = await list.boundingBox()
  const newest = await list.getByText('Seven').boundingBox()
  expect(newest!.y + newest!.height).toBeLessThanOrEqual(room!.y + room!.height)
})

test('a finished line that is longer than the list of today shows its beginning there', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/')
  const note = page.getByRole('textbox', { name: 'Note to try' })
  await note.fill('Call Ada about Friday. '.repeat(20).trim())

  // Act
  await note.press('Meta+Enter')

  // Assert
  const list = page.getByRole('list', { name: 'Finished today' })
  const room = await list.boundingBox()
  const time = await list.getByText(/^\d+:\d\d [AP]M$/).boundingBox()
  expect(time!.y).toBeGreaterThanOrEqual(room!.y)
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
  // Nobody gets this answer offered before the first letter.
  await page.getByRole('combobox').fill('hide the icon')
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
