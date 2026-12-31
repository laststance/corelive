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
  saved: Record<string, unknown> | Error = {},
) {
  // A second id would be a second completion, so a test that expects the first one fails.
  vi.spyOn(crypto, 'randomUUID')
    .mockReturnValueOnce(REQUEST)
    .mockReturnValue('00000000-0000-4000-8000-0000000000bb')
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
      storage: {
        local: {
          get: async () => {
            if (saved instanceof Error) throw saved
            return saved
          },
          set: store,
        },
      },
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

// Value: protects=pressing again after a lost answer; fails_when=the second press sends another id or other text, so the page is added twice or refused; no_claim=that the app joins equal ids, which WorkspaceService covers.
test.each([
  { how: 'the app says so', lost: { ok: false, reason: 'result-unknown' } },
  { how: 'the helper ends', lost: new Error('Native host has exited.') },
])(
  'after an answer that was lost because $how, the same page is sent again and cannot be changed',
  async ({ lost }) => {
    // Arrange
    const { send, user } = await openPopup([
      CATEGORIES,
      lost,
      { ok: true, path: 'Work' },
    ])
    await user.click(screen.getByRole('button', { name: 'Add to finished' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'CoreLive did not answer. Press again; the page is added only once.',
    )
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeDisabled()
    await user.type(
      screen.getByRole('textbox', { name: 'Finished task' }),
      ' changed',
    )

    // Act
    await user.click(screen.getByRole('button', { name: 'Add to finished' }))

    // Assert
    expect(await screen.findByText('Added to Work.')).toBeVisible()
    const page = {
      type: 'add',
      requestId: '00000000-0000-4000-8000-0000000000aa',
      categoryId: '00000000-0000-4000-8000-000000000001',
      title: 'How trees grow https://example.com/trees',
    }
    expect(send).toHaveBeenNthCalledWith(2, 'com.corelive.app', page)
    expect(send).toHaveBeenNthCalledWith(3, 'com.corelive.app', page)
  },
)

// Value: protects=the category offered next time; fails_when=one that was picked while the page was being added is remembered; no_claim=Chrome's storage.
test('while the page is being added, its category cannot change, and that one is remembered', async () => {
  // Arrange
  let answer: (value: unknown) => void = () => undefined
  const { store, user } = await openPopup([
    CATEGORIES,
    new Promise((resolve) => {
      answer = resolve
    }),
  ])

  // Act
  await user.click(screen.getByRole('button', { name: 'Add to finished' }))

  // Assert
  expect(screen.getByRole('combobox', { name: 'Category' })).toBeDisabled()

  // Act
  answer({ ok: true, path: 'Work' })

  // Assert
  expect(await screen.findByText('Added to Work.')).toBeVisible()
  expect(store).toHaveBeenCalledWith({
    lastCategoryId: '00000000-0000-4000-8000-000000000001',
  })
})

// Value: protects=changing the page after a definite refusal; fails_when=the form stays locked; no_claim=none beyond protects.
test('after a refusal the title and the category can be changed', async () => {
  // Arrange
  const { user } = await openPopup([
    CATEGORIES,
    { ok: false, reason: 'refused' },
  ])

  // Act
  await user.click(screen.getByRole('button', { name: 'Add to finished' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'CoreLive could not add this page.',
  )
  expect(screen.getByRole('combobox', { name: 'Category' })).toBeEnabled()
  const title = screen.getByRole('textbox', { name: 'Finished task' })
  await user.type(title, '!')
  expect(title).toHaveValue('How trees grow!')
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

// Value: protects=the way out when the switch is on; fails_when=the reader is sent to a switch that is on already; no_claim=which answer the helper gives, which chromeHost covers.
test.each([
  {
    state: 'CoreLive is closed',
    answer: { ok: false, reason: 'app-unavailable' },
  },
  { state: 'the helper stops', answer: new Error('Native host has exited.') },
])('when $state the popup asks to open CoreLive', async ({ answer }) => {
  // Arrange / Act
  await openPopup([answer])

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    /^Open CoreLive and try again\.$/,
  )
})

// Value: protects=words the reader adds to a long title; fails_when=they are cut from the task without a word, or the hint stays when all fits; no_claim=which characters are kept, which finishedTask covers.
test('a title that is too long says how much CoreLive keeps', async () => {
  // Arrange — the address has 23 characters, which leaves 231 for the title.
  const { send, user } = await openPopup(
    [CATEGORIES, { ok: true, path: 'Work' }],
    {
      title: 'a'.repeat(240),
      url: 'https://example.com/trees',
    },
  )
  const title = screen.getByRole('textbox', { name: 'Finished task' })

  // Act + Assert
  expect(
    screen.getByText('Too long. CoreLive keeps the first 228 characters.'),
  ).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Add to finished' }))
  expect(send).toHaveBeenLastCalledWith(
    'com.corelive.app',
    expect.objectContaining({
      title: `${'a'.repeat(228)}… https://example.com/trees`,
    }),
  )
  expect(title).toHaveValue('a'.repeat(240))
})

// Value: protects=the way out when CoreLive is open but cannot list the categories; fails_when=the reader is asked to open what is open; no_claim=when the helper answers so, which chromeHost covers.
test('when CoreLive refuses to list the categories the popup does not ask to open it', async () => {
  // Arrange / Act
  await openPopup([{ ok: false, reason: 'refused' }])

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    /^CoreLive could not list your categories\. Try again\.$/,
  )
})

// Value: protects=typing with a screen reader; fails_when=the same hint is written again for every letter, which is said again each time; no_claim=what a screen reader says.
test('the hint about a long title stays as it is while the reader types', async () => {
  // Arrange
  const { user } = await openPopup([CATEGORIES], {
    title: 'a'.repeat(240),
    url: 'https://example.com/trees',
  })
  const hint = screen.getByText(
    'Too long. CoreLive keeps the first 228 characters.',
  )
  const writtenText = hint.firstChild

  // Act
  await user.type(
    screen.getByRole('textbox', { name: 'Finished task' }),
    ' and why',
  )

  // Assert
  expect(hint.firstChild).toBe(writtenText)
  expect(hint).toBeVisible()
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
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveDisplayValue(
    'Not available',
  )
  expect(screen.getByRole('button', { name: 'Add to finished' })).toBeDisabled()
  expect(send).not.toHaveBeenCalled()
})

// Value: protects=one finished task for one page; fails_when=a second answer that does not know the page unlocks it, so a changed page is sent under the same id; no_claim=which codes the app sends.
test.each([
  { reason: 'app-unavailable', isLocked: true },
  { reason: 'refused', isLocked: true },
  { reason: 'category-unavailable', isLocked: false },
])(
  'after a lost answer, "$reason" leaves the title locked: $isLocked',
  async ({ reason, isLocked }) => {
    // Arrange
    const { send, user } = await openPopup([
      CATEGORIES,
      { ok: false, reason: 'result-unknown' },
      { ok: false, reason },
      CATEGORIES,
    ])
    const button = screen.getByRole('button', { name: 'Add to finished' })
    await user.click(button)
    await waitFor(() => expect(button).toBeEnabled())

    // Act
    await user.click(button)

    // Assert
    await waitFor(() => expect(button).toBeEnabled())
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(
      screen.getByRole<HTMLTextAreaElement>('textbox', {
        name: 'Finished task',
      }).readOnly,
    ).toBe(isLocked)
  },
)

test('a page counts as added also when Chrome cannot remember its category', async () => {
  // Arrange
  const { store, user } = await openPopup([
    CATEGORIES,
    { ok: true, path: 'Work' },
  ])
  store.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'))

  // Act
  await user.click(screen.getByRole('button', { name: 'Add to finished' }))

  // Assert
  expect(await screen.findByText('Added to Work.')).toBeVisible()
})

test('the popup offers the default category when Chrome cannot read the last one', async () => {
  // Arrange / Act
  await openPopup([CATEGORIES], undefined, new Error('Storage is broken'))

  // Assert
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveDisplayValue(
    'Work',
  )
  expect(screen.getByRole('button', { name: 'Add to finished' })).toBeEnabled()
})
