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
  'somebody with a window of %i by %i sees the download, the button for a line and what a reload does without scrolling',
  async ([width, height], { person }) => {
    // Arrange
    const page = await person.openSignedOut('/')

    // Act
    await page.setViewportSize({ width, height })

    // Assert
    for (const control of [
      page.getByRole('link', { name: 'Download for Mac' }).first(),
      page.getByRole('button', { name: /^Finish the line/ }),
      page.getByText('A reload brings the example back.'),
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

/** The scripts of the website, which a slow or broken connection brings late or never. */
const SCRIPTS = /\/_next\/static\/.*\.js/

// Value: protects=somebody on a slow connection sees at once what to do, and hits what they aim at; fails_when=the page waits for its scripts, or the guess pushes something away when they arrive; no_claim=how long the scripts take.
test('a wrong address is of use before its scripts arrive, and nothing moves when they do', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/privacy')
  const scripts = Promise.withResolvers<void>()
  await page.route(SCRIPTS, async (route) => {
    await scripts.promise
    await route.continue()
  })
  /** Where everything stands that somebody can press, without the guess itself. */
  const readPlaces = async () =>
    page.locator('a, button').evaluateAll((controls) =>
      controls
        .map((control) => {
          const { x, y, width, height } = control.getBoundingClientRect()
          return { name: control.textContent, x, y, width, height }
        })
        .filter(({ name }) => name !== 'Sign in to open Settings'),
    )

  // Act
  await page.goto('/setings', { waitUntil: 'commit' })

  // Assert
  await page.getByText(/^Check the address for a typing mistake\./).waitFor()
  await page.getByRole('button', { name: 'Search the help' }).waitFor()
  const start = page.getByRole('link', { name: 'Start page' })
  await expect.poll(async () => start.getAttribute('href')).toBe('/')
  const places = await readPlaces()

  // Act
  scripts.resolve()

  // Assert
  await page.getByRole('link', { name: 'Sign in to open Settings' }).waitFor()
  expect(await readPlaces()).toEqual(places)
})

// Value: protects=somebody whose scripts get lost still finds help; fails_when=the field for the search does nothing without them; no_claim=the search itself.
test('at a wrong address whose scripts never arrive, the search leads to all questions', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/privacy')
  await page.route(SCRIPTS, async (route) => route.abort())
  await page.goto('/setings')

  // Act
  await page.getByRole('button', { name: 'Search the help' }).click()

  // Assert
  await page.waitForURL(/\/help\?#questions$/)
  await page.getByRole('heading', { name: 'Help', level: 1 }).waitFor()
})

// Value: protects=somebody with an old tab is not sent to look for a fault in their connection, and whoever changes their mind gets the page that they had; fails_when=a refused script is called a lost connection, a failed page offers no Cancel, or it waits for good after it; no_claim=why the server refuses a script.
test('a page whose script is refused says so, and opens by itself after a waiting link was given up', async ({
  person,
}) => {
  // Arrange
  const page = await person.openSignedOut('/privacy')
  const header = page.getByRole('banner')
  await page.route(SCRIPTS, async (route) => route.fulfill({ status: 404 }))

  // Act
  await header.getByRole('link', { name: 'Help' }).click()

  // Assert
  await page
    .getByText(
      'A part of this page did not arrive. “Try again” loads the page anew.',
    )
    .waitFor()

  // Act
  await page.unroute(SCRIPTS)
  await page.context().setOffline(true)
  await header.getByRole('link', { name: 'Sign in' }).click()
  await page
    .getByText(/^“Sign in” opens when the connection is back\./)
    .waitFor()
  await page.getByRole('button', { name: 'Cancel' }).click()

  // Assert
  await page
    .getByText('This page opens by itself when the connection is back.')
    .waitFor()

  // Act
  await page.context().setOffline(false)

  // Assert
  await page.getByRole('heading', { name: 'Help', level: 1 }).waitFor()
  expect(new URL(page.url()).pathname).toBe('/help')
})
