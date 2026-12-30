// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { startPopup, type PopupChrome } from './popup'

const WORK = '00000000-0000-4000-8000-000000000001'
const READING = '00000000-0000-4000-8000-000000000002'
const REQUEST = '00000000-0000-4000-8000-0000000000aa'
const CATEGORIES = {
  ok: true as const,
  categories: [
    { id: WORK, path: 'Work', isDefault: true },
    { id: READING, path: 'Work / Reading', isDefault: false },
  ],
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/** Opens the real popup.html with a fake Chrome that answers from `answers`, one per request. */
async function openPopup(
  answers: unknown[],
  tab: { title?: string; url?: string } = {
    title: 'How trees grow',
    url: 'https://example.com/trees?utm_source=mail',
  },
  saved: Record<string, unknown> = {},
) {
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(REQUEST)
  const page = new DOMParser().parseFromString(
    readFileSync(join(__dirname, 'popup.html'), 'utf8'),
    'text/html',
  )
  document.body.replaceChildren(page.querySelector('form')!)
  const send = vi.fn(async () => {
    const answer = answers.shift()
    if (answer instanceof Error) throw answer
    return answer
  })
  const store = vi.fn(async () => undefined)
  const close = vi.fn()
  await startPopup(
    {
      tabs: { query: async () => [tab] },
      runtime: { sendNativeMessage: send },
      storage: { local: { get: async () => saved, set: store } },
    } as unknown as PopupChrome,
    close,
  )
  return { send, store, close, user: userEvent.setup() }
}

// Value: protects=the main path; fails_when=the page is sent with other text, category or id, or the choice is not kept; no_claim=Chrome's own messaging, which the run in Chromium covers.
test('Enter adds the page to the chosen category, and the popup closes', async () => {
  // Arrange
  const { send, store, close, user } = await openPopup([
    CATEGORIES,
    { ok: true, path: 'Work / Reading' },
  ])
  expect(screen.getByText('https://example.com/trees')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Add to finished' })).toHaveFocus()
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Category' }),
    'Work / Reading',
  )

  // Act
  await user.click(screen.getByRole('textbox', { name: 'Finished task' }))
  await user.keyboard('{Enter}')

  // Assert
  expect(await screen.findByText('Added to Work / Reading.')).toBeVisible()
  expect(send).toHaveBeenLastCalledWith('com.corelive.app', {
    type: 'add',
    requestId: '00000000-0000-4000-8000-0000000000aa',
    categoryId: '00000000-0000-4000-8000-000000000002',
    title: 'How trees grow https://example.com/trees',
  })
  expect(store).toHaveBeenCalledWith({
    lastCategoryId: '00000000-0000-4000-8000-000000000002',
  })
  await waitFor(() => expect(close).toHaveBeenCalledOnce(), { timeout: 3000 })
})

// Value: protects=the category that is chosen first; fails_when=the last one is forgotten, or one that is gone stays chosen; no_claim=Chrome's storage.
test.each([
  { last: READING, chosen: 'Work / Reading' },
  { last: '00000000-0000-4000-8000-0000000000ff', chosen: 'Work' },
])('the popup starts with $chosen', async ({ last, chosen }) => {
  // Arrange / Act
  await openPopup([CATEGORIES], undefined, { lastCategoryId: last })

  // Assert
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveDisplayValue(
    chosen,
  )
})

// Value: protects=pressing again after a lost answer; fails_when=the second press sends another id and the page is added twice; no_claim=that the app joins equal ids, which WorkspaceService covers.
test('pressing again after a lost answer sends the same request', async () => {
  // Arrange
  const { send, user } = await openPopup([
    CATEGORIES,
    { ok: false, reason: 'result-unknown' },
    { ok: true, path: 'Work' },
  ])
  await user.click(screen.getByRole('button', { name: 'Add to finished' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'CoreLive did not answer. Press again; the page is added only once.',
  )

  // Act
  await user.keyboard('{Enter}')

  // Assert
  expect(await screen.findByText('Added to Work.')).toBeVisible()
  expect(send.mock.calls[2]).toEqual(send.mock.calls[1])
})

// Value: protects=what the reader learns when the connection is missing; fails_when=the popup stays empty or lets them press; no_claim=Chrome's exact error.
test('without a connection the popup says where to turn it on', async () => {
  // Arrange / Act
  await openPopup([new Error('Specified native messaging host not found.')])

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Turn on “Chrome extension” in CoreLive → Settings → Application.',
  )
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveDisplayValue(
    'Not available',
  )
  expect(screen.getByRole('button', { name: 'Add to finished' })).toBeDisabled()
})

// Value: protects=a category deleted while the popup is open; fails_when=the old list stays or the title is lost; no_claim=none beyond protects.
test('when the category is gone, the popup loads the list again and keeps the title', async () => {
  // Arrange
  const { user } = await openPopup([
    CATEGORIES,
    { ok: false, reason: 'category-unavailable' },
    {
      ok: true,
      categories: [{ id: READING, path: 'Reading', isDefault: true }],
    },
  ])
  const title = screen.getByRole('textbox', { name: 'Finished task' })
  await user.clear(title)
  await user.type(title, 'Trees')

  // Act
  await user.click(screen.getByRole('button', { name: 'Add to finished' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This category is gone. Choose another one.',
  )
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveDisplayValue(
    'Reading',
  )
  expect(title).toHaveValue('Trees')
})

// Value: protects=pages that cannot be added; fails_when=the popup asks the app or offers the button; no_claim=none beyond protects.
test('on a page that is not a web page the popup asks for one', async () => {
  // Arrange / Act
  const { send } = await openPopup([], { url: 'chrome://extensions/' })

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('Open a web page first.')
  expect(screen.getByRole('button', { name: 'Add to finished' })).toBeDisabled()
  expect(send).not.toHaveBeenCalled()
})
