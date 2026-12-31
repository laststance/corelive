import { ORPCError } from '@orpc/client'
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DeleteAccount } from './DeleteAccount'

const { signOut, deleteOnServer } = vi.hoisted(() => ({
  signOut: vi.fn(),
  deleteOnServer: vi.fn(),
}))
vi.mock('@clerk/nextjs', () => ({
  useClerk: () => ({ signOut }),
}))
vi.mock('@/lib/orpc/client-query', () => ({
  orpc: {
    account: {
      delete: { mutationOptions: () => ({ mutationFn: deleteOnServer }) },
    },
  },
}))

let queryClient: QueryClient

/** Opens the dialog as a person does from the Settings page. */
async function openDialog() {
  const user = userEvent.setup()
  queryClient = new QueryClient()
  queryClient.setQueryData(['journal'], ['Water the plants'])
  render(
    <QueryClientProvider client={queryClient}>
      <DeleteAccount clerkId="user_ada" email="ada@example.com" />
    </QueryClientProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Delete account' }))
  return user
}

beforeEach(() => {
  signOut.mockResolvedValue(undefined)
  deleteOnServer.mockResolvedValue({ isSignInDeleted: true })
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  window.localStorage.clear()
})

test('the typed word deletes the account and leads to the start page', async () => {
  // Arrange
  window.localStorage.setItem('corelive-selected-category', '7')
  window.localStorage.setItem('corelive.yir-shown-year.user_ada', '2026')
  window.localStorage.setItem('REACT_QUERY_OFFLINE_CACHE', 'Water the plants')
  window.localStorage.setItem('corelive-dashboard-theme-owner', 'user_ada')
  // The editor that the website had once kept drafts only here.
  window.localStorage.setItem('corelive.local-note.v1', 'user_ada: a draft')
  window.localStorage.setItem('corelive.yir-shown-year.user_grace', '2026')
  const user = await openDialog()
  const confirm = screen.getByRole('button', { name: 'Delete account' })
  expect(confirm).toBeDisabled()

  // Act
  await user.type(screen.getByRole('textbox'), 'delete')
  await user.click(confirm)

  // Assert
  expect(deleteOnServer.mock.calls[0]?.[0]).toEqual({
    confirmation: 'delete',
    expectedAccountId: 'user_ada',
  })
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirectUrl: '/' })
  // Another person who uses this browser keeps their choices.
  expect({ ...window.localStorage }).toEqual({
    'corelive.yir-shown-year.user_grace': '2026',
    'corelive.local-note.v1': 'user_ada: a draft',
    // Tells the other tabs of this browser to keep nothing more of the account.
    corelive_deleted_user_ada: '1',
  })
  expect(document.cookie).toBe('corelive_deleted_user_ada=1')
})

test('the dialog opens ready for the word', async () => {
  // Arrange
  const user = await openDialog()

  // Act
  await user.keyboard('delete{Enter}')

  // Assert
  expect(deleteOnServer).toHaveBeenCalledOnce()
})

test('Return on another word deletes nothing', async () => {
  // Arrange
  const user = await openDialog()

  // Act
  await user.type(screen.getByRole('textbox'), 'remove{Enter}')

  // Assert
  expect(deleteOnServer).not.toHaveBeenCalled()
})

test('when only the sign-in is left, the dialog says so and the same button finishes', async () => {
  // Arrange
  deleteOnServer.mockResolvedValueOnce({ isSignInDeleted: false })
  const user = await openDialog()

  // Act
  await user.type(screen.getByRole('textbox'), 'delete{Enter}')

  // Assert
  expect(
    await screen.findByText(
      'Your data is deleted. The sign-in could not be removed. Try again.',
    ),
  ).toBeVisible()
  expect(signOut).not.toHaveBeenCalled()

  // Act
  await user.click(screen.getByRole('button', { name: 'Delete account' }))

  // Assert
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirectUrl: '/' })
})

test('without a connection the person stays signed in and learns that it did not work', async () => {
  // Arrange
  deleteOnServer.mockRejectedValue(new Error('offline'))
  const user = await openDialog()

  // Act
  await user.type(screen.getByRole('textbox'), 'delete{Enter}')

  // Assert
  expect(
    await screen.findByText(
      'No answer came, so your account may or may not be deleted. Check your connection and try again.',
    ),
  ).toBeVisible()
  expect(signOut).not.toHaveBeenCalled()
})

// Value: protects=nobody is told a guess about a deletion; fails_when=a server that failed is taken for a lost connection, or for "nothing was deleted"; no_claim=what the server has deleted.
test('a server that fails is not called a lost connection', async () => {
  // Arrange
  deleteOnServer.mockRejectedValue(new ORPCError('INTERNAL_SERVER_ERROR'))
  const user = await openDialog()

  // Act
  await user.type(screen.getByRole('textbox'), 'delete{Enter}')

  // Assert
  expect(
    await screen.findByText(
      'CoreLive had a problem, so your account may or may not be deleted. It is not your connection. Try again; a second time does no harm.',
    ),
  ).toBeVisible()
})

test('Cancel closes the dialog, and the word has to be typed again', async () => {
  // Arrange
  const user = await openDialog()
  await user.type(screen.getByRole('textbox'), 'delete')

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(screen.getByRole('button', { name: 'Delete account' }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue('')
  expect(deleteOnServer).not.toHaveBeenCalled()
})

test('a browser that denies its storage still leads to the start page', async () => {
  // Arrange
  const user = await openDialog()
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError')
  })

  // Act
  await user.keyboard('delete{Enter}')
  vi.restoreAllMocks()

  // Assert
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirectUrl: '/' })
})

test('Escape does not hide a deletion that is under way', async () => {
  // Arrange
  let answer: (value: { isSignInDeleted: boolean }) => void = () => {}
  deleteOnServer.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const user = await openDialog()
  await user.keyboard('delete{Enter}')

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.getByRole('button', { name: 'Deleting…' })).toBeVisible()

  // Act
  answer({ isSignInDeleted: true })

  // Assert
  await vi.waitFor(() =>
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirectUrl: '/' }),
  )
  expect(deleteOnServer).toHaveBeenCalledOnce()
})

test('without a connection it fails at once and never deletes later by itself', async () => {
  // Arrange
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  onlineManager.setOnline(false)
  deleteOnServer.mockRejectedValue(new TypeError('Failed to fetch'))
  const user = await openDialog()

  // Act
  await user.keyboard('delete{Enter}')

  // Assert
  expect(await screen.findByText(/No answer came/)).toBeVisible()
  onlineManager.setOnline(true)
  expect(deleteOnServer).toHaveBeenCalledOnce()
})

test('a second press after the account is gone says how to find out', async () => {
  // Arrange
  deleteOnServer.mockRejectedValue(new ORPCError('UNAUTHORIZED'))
  const user = await openDialog()

  // Act
  await user.keyboard('delete{Enter}')

  // Assert
  expect(
    await screen.findByText(
      'You are no longer signed in. If you cannot sign in again, your account is deleted.',
    ),
  ).toBeVisible()
})

test('the dialog names the account that it deletes', async () => {
  // Act
  await openDialog()

  // Assert
  expect(screen.getByRole('alertdialog')).toHaveTextContent('ada@example.com')
})

test('when only the sign-in is left, no finished line stays in the browser', async () => {
  // Arrange
  window.localStorage.setItem('REACT_QUERY_OFFLINE_CACHE', 'Water the plants')
  deleteOnServer.mockResolvedValue({ isSignInDeleted: false })
  const user = await openDialog()

  // Act
  await user.keyboard('delete{Enter}')

  // Assert
  expect(
    await screen.findByText(/The sign-in could not be removed/),
  ).toBeVisible()
  expect(window.localStorage.getItem('REACT_QUERY_OFFLINE_CACHE')).toBeNull()
  expect(queryClient.getQueryData(['journal'])).toBeUndefined()
})

test('another account that signed in meanwhile stays, and the person learns it', async () => {
  // Arrange
  deleteOnServer.mockRejectedValue(new ORPCError('FORBIDDEN'))
  const user = await openDialog()

  // Act
  await user.keyboard('delete{Enter}')

  // Assert
  expect(
    await screen.findByText(
      'Nothing was deleted, because another account is signed in now. Reload the page.',
    ),
  ).toBeVisible()
  expect(signOut).not.toHaveBeenCalled()
})

test('the next person does not start with the theme of the deleted account', async () => {
  // Arrange
  window.localStorage.setItem('corelive-theme', 'dark')
  window.localStorage.setItem('corelive-dashboard-theme-owner', 'user_ada')
  const user = await openDialog()

  // Act
  await user.keyboard('delete{Enter}')

  // Assert
  expect(window.localStorage.getItem('corelive-theme')).toBeNull()
})

test('a full browser storage loses no draft that is only in this browser', async () => {
  // Arrange
  const user = await openDialog()
  const kept = new Map([['corelive.local-note.v1', 'An old draft']])
  vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
    length: 1,
    clear: () => kept.clear(),
    key: () => 'corelive.local-note.v1',
    getItem: (key) => kept.get(key) ?? null,
    removeItem: (key) => void kept.delete(key),
    setItem: () => {
      throw new DOMException('full', 'QuotaExceededError')
    },
  })

  // Act
  await user.keyboard('delete{Enter}')
  vi.restoreAllMocks()

  // Assert
  expect(kept.get('corelive.local-note.v1')).toBe('An old draft')
  expect(document.cookie).toBe('corelive_deleted_user_ada=1')
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirectUrl: '/' })
})

test('a second press never leaves the other tabs without the mark', async () => {
  // Arrange: Clerk fails first, and the browser refuses the cookie
  vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
  deleteOnServer.mockResolvedValueOnce({ isSignInDeleted: false })
  const user = await openDialog()
  await user.keyboard('delete{Enter}')
  expect(await screen.findByText(/could not be removed/)).toBeVisible()
  const storage = window.localStorage
  const removed: string[] = []
  const removeItem = storage.removeItem.bind(storage)
  vi.spyOn(storage, 'removeItem').mockImplementation((key) => {
    removed.push(key)
    removeItem(key)
  })

  // Act
  await user.keyboard('{Enter}')
  vi.restoreAllMocks()

  // Assert
  expect(deleteOnServer).toHaveBeenCalledTimes(2)
  expect(removed).not.toContain('corelive_deleted_user_ada')
  expect(storage.getItem('corelive_deleted_user_ada')).toBe('1')
})

test('the kept lines make room for the mark in a full storage', async () => {
  // Arrange: the browser refuses the cookie, and something new fits only after the lines are gone
  vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
  const user = await openDialog()
  const lines = 'REACT_QUERY_OFFLINE_CACHE'
  const kept = new Map([[lines, 'Water the plants']])
  vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
    length: 0,
    clear: () => kept.clear(),
    key: () => null,
    getItem: (key) => kept.get(key) ?? null,
    removeItem: (key) => void kept.delete(key),
    setItem: (key, value) => {
      if (kept.has(lines)) throw new DOMException('full', 'QuotaExceededError')
      kept.set(key, value)
    },
  })

  // Act
  await user.keyboard('delete{Enter}')
  vi.restoreAllMocks()

  // Assert
  expect([...kept.keys()]).toEqual(['corelive_deleted_user_ada'])
})
