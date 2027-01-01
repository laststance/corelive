import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { setCategoryNotice, useCategoryNews } from '@/lib/categoryNotice'
import { keepUndo, readKeptUndo } from '@/lib/keptUndo'

import { useLogout } from './useLogout'

const { signOut, notify } = vi.hoisted(() => ({
  signOut: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('@clerk/nextjs', () => ({ useClerk: () => ({ signOut }) }))
vi.mock('sonner', () => ({ toast: { error: notify } }))

afterEach(() => {
  vi.resetAllMocks()
  window.localStorage.clear()
})

/** Shows a page whose finished lines are in memory and in the browser's storage. */
function openSignedInPage() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(['journal'], ['Water the plants'])
  window.localStorage.setItem('REACT_QUERY_OFFLINE_CACHE', 'Water the plants')
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return { queryClient, ...renderHook(() => useLogout(), { wrapper }) }
}

test('after logging out no finished line stays in the browser', async () => {
  // Arrange
  signOut.mockResolvedValue(undefined)
  const { result, queryClient } = openSignedInPage()

  // Act
  await act(async () => result.current.logOut())

  // Assert
  expect(window.localStorage.getItem('REACT_QUERY_OFFLINE_CACHE')).toBeNull()
  expect(queryClient.getQueryData(['journal'])).toBeUndefined()
})

// Value: protects=the promise of the privacy page that the browser's copy goes away with a logout; fails_when=the undo of the Skill Tree is offered to the next person in this tab; no_claim=other tabs, which close with their own entry.
test('after logging out the undo of the Skill Tree is not kept', async () => {
  // Arrange
  signOut.mockResolvedValue(undefined)
  keepUndo(7, [81, 82])
  expect(readKeptUndo(7)).toEqual([81, 82])
  const { result } = openSignedInPage()

  // Act
  await act(async () => result.current.logOut())

  // Assert
  expect(readKeptUndo(7)).toEqual([])
})

// Value: protects=the next person in this tab sees no category of the one before; fails_when=the message of a deletion and its Undo outlive the sign-out; no_claim=what the server answers to such an Undo, which categoryRestore.test.ts has.
test('after logging out the message about a category is gone', async () => {
  // Arrange
  signOut.mockResolvedValue(undefined)
  const { result, queryClient } = openSignedInPage()
  const { result: notice } = renderHook(useCategoryNews, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
  act(() =>
    setCategoryNotice(queryClient, {
      text: 'Work is added.',
      undo: { kind: 'create', id: 7, after: { name: 'Work' } },
    }),
  )
  expect(notice.current.steps).toHaveLength(1)

  // Act
  await act(async () => result.current.logOut())

  // Assert
  expect(notice.current).toEqual({ text: null, steps: [] })
})

test('an answer that comes after the sign-out says nothing to the next account', () => {
  // Arrange: each account has a query client of its own.
  const [lastAccount, nextAccount] = [new QueryClient(), new QueryClient()]
  const { result: notice } = renderHook(useCategoryNews, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={nextAccount}>{children}</QueryClientProvider>
    ),
  })

  // Act
  act(() => setCategoryNotice(lastAccount, { text: 'Work is deleted.' }))

  // Assert
  expect(notice.current).toEqual({ text: null, steps: [] })
})

test('when logging out fails, the person still sees their lines and learns it', async () => {
  // Arrange
  signOut.mockRejectedValue(new Error('offline'))
  const { result, queryClient } = openSignedInPage()

  // Act
  await act(async () => result.current.logOut())

  // Assert
  expect(queryClient.getQueryData(['journal'])).toEqual(['Water the plants'])
  expect(notify).toHaveBeenCalledWith(
    'You are still signed in. Signing out did not work. Try again.',
  )
})

test('other tabs learn of the logout', async () => {
  // Arrange
  signOut.mockResolvedValue(undefined)
  const { result } = openSignedInPage()
  const otherTab = new BroadcastChannel('corelive-queries-forgotten')
  const heard = new Promise((resolve) => {
    otherTab.addEventListener('message', resolve)
  })

  // Act
  await act(async () => result.current.logOut())

  // Assert
  await expect(heard).resolves.toBeDefined()
  otherTab.close()
})
