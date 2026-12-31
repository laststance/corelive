import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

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

test('when logging out fails, the person still sees their lines and learns it', async () => {
  // Arrange
  signOut.mockRejectedValue(new Error('offline'))
  const { result, queryClient } = openSignedInPage()

  // Act
  await act(async () => result.current.logOut())

  // Assert
  expect(queryClient.getQueryData(['journal'])).toEqual(['Water the plants'])
  expect(notify).toHaveBeenCalledWith(
    'You are still signed in. Logging out did not work. Try again.',
  )
})

test('other tabs learn of the logout also when nothing was kept yet', async () => {
  // Arrange: a browser tells its other tabs only of an entry that was there
  signOut.mockResolvedValue(undefined)
  const { result } = openSignedInPage()
  const kept = new Map<string, string>()
  const removed: (string | undefined)[] = []
  vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
    length: 0,
    clear: () => kept.clear(),
    key: () => null,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => {
      removed.push(kept.get(key))
      kept.delete(key)
    },
  })

  // Act
  await act(async () => result.current.logOut())

  // Assert
  vi.restoreAllMocks()
  expect(removed).toEqual([''])
  expect(kept.size).toBe(0)
})
