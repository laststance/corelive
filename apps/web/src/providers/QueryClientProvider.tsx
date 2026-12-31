'use client'

import { useAuth } from '@clerk/nextjs'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import {
  IsRestoringProvider,
  QueryClientProvider as TanstackQueryClientProvider,
  type QueryClient,
} from '@tanstack/react-query'
import {
  persistQueryClientRestore,
  persistQueryClientSubscribe,
} from '@tanstack/react-query-persist-client'
import type * as React from 'react'
import { useRef, useState } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import {
  PERSISTED_QUERY_MAX_AGE_MS,
  PERSISTED_QUERY_STORAGE_KEY,
} from '@/lib/constants/query'
import {
  isAccountMarkedDeleted,
  isRefusedAsDeleted,
  markAccountDeleted,
} from '@/lib/deletedAccountMark'
import { onTabsForget } from '@/lib/forgottenQueries'
import { openStorage } from '@/lib/openStorage'
import { createQueryClient } from '@/lib/query/createQueryClient'

/** The queries of one account in this tab. {@link QueryClientProvider} replaces it when the account changes. */
interface QuerySession {
  /** Undefined until Clerk has answered, null when nobody is signed in. */
  accountId: string | null | undefined
  queryClient: QueryClient
  /** Counts the replaced clients; their children mount again. */
  generation: number
}

/**
 * Restores the kept queries of one account and saves its changes from then on.
 * @param queryClient - The client of that account.
 * @param accountId - Clerk's user id. Queries that another account kept are deleted, not restored.
 * @param onRestored - Called when queries may start; also when nothing was kept.
 * @returns Stops saving. A write that still waits is dropped.
 * @example const stop = keepQueries(queryClient, 'user_1', () => setRestored(session))
 */
function keepQueries(
  queryClient: QueryClient,
  accountId: string,
  onRestored: () => void,
): () => void {
  const storage = openStorage()
  if (!storage) {
    onRestored()
    return () => undefined
  }
  /** Set when the server says so, because the browser may refuse to keep the mark. */
  let isRefused = false
  const isDeleted = (): boolean =>
    isRefused || isAccountMarkedDeleted(accountId)
  let isCurrent = true
  let stopSaving = (): void => undefined
  const options = {
    queryClient,
    // Match persistence lifetime to Query gcTime so restored Home data survives the documented seven-day window.
    maxAge: PERSISTED_QUERY_MAX_AGE_MS,
    // Reject older response shapes before hydration without touching other storage entries.
    // Bumped when `category.list` gained `completionCount`, so no cached list lacks it.
    buster: `orpc-v2-completion-count:${accountId}`,
    persister: createSyncStoragePersister({
      key: PERSISTED_QUERY_STORAGE_KEY,
      storage: {
        getItem: (key) => storage.getItem(key),
        removeItem: (key) => storage.removeItem(key),
        // It writes up to a second later, when somebody else can be signed in.
        setItem: (key, value) => {
          if (!isCurrent) return
          if (isDeleted()) storage.removeItem(key)
          else storage.setItem(key, value)
        },
      },
    }),
  }
  if (isDeleted()) storage.removeItem(PERSISTED_QUERY_STORAGE_KEY)
  void persistQueryClientRestore(options)
    // Unreadable queries are gone; the server still has them.
    .catch(() => undefined)
    .then(() => {
      if (!isCurrent) return
      // The page may hold lines that the server sent before the deletion.
      if (isDeleted()) void queryClient.resetQueries()
      stopSaving = persistQueryClientSubscribe(options)
      onRestored()
    })
  // The answers are asked for again, because the server knows whether this tab may still see them.
  const stopListening = onTabsForget(() => void queryClient.resetQueries())
  /** A tab that slept while the account was deleted heard nothing of it. */
  const forgetWhenShown = (): void => {
    if (isDeleted()) void queryClient.resetQueries()
  }
  document.addEventListener('visibilitychange', forgetWhenShown)
  // Without a mark, the first answer of the server to a tab that wakes up still tells.
  const stopWatching = queryClient.getQueryCache().subscribe(({ query }) => {
    if (isDeleted() || !isRefusedAsDeleted(query.state.fetchFailureReason))
      return
    isRefused = true
    markAccountDeleted(accountId)
    void queryClient.resetQueries()
  })
  return (): void => {
    isCurrent = false
    stopSaving()
    stopListening()
    stopWatching()
    document.removeEventListener('visibilitychange', forgetWhenShown)
  }
}

/**
 * Provides TanStack Query and keeps the answers in localStorage for the next visit.
 *
 * Shared-device safety: queries belong to one account. They are restored only after Clerk has
 * named it, and a sign-out deletes them, also one that happened while no tab was open.
 *
 * When the account changes, the whole QueryClient is replaced and the children mount again.
 * `queryClient.clear()` stops running queries but not running mutations: a late `onSuccess` of the
 * old account would write into the cache of the new one. It now reaches a client nobody shows.
 *
 * Mounted once, by {@link ApplicationProviders}.
 * @param children - The pages that read and change data.
 * @example <QueryClientProvider><App /></QueryClientProvider>
 */
export const QueryClientProvider = function QueryClientProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const { isLoaded, userId } = useAuth()
  const [session, setSession] = useState<QuerySession>(() => ({
    accountId: undefined,
    queryClient: createQueryClient(),
    generation: 0,
  }))
  const [restored, setRestored] = useState<QuerySession | null>(null)

  // While Clerk changes the account it answers nothing; the old one counts until then.
  const accountId = isLoaded ? (userId ?? null) : session.accountId
  if (accountId !== session.accountId)
    setSession(
      session.accountId
        ? {
            accountId,
            queryClient: createQueryClient(),
            generation: session.generation + 1,
          }
        : // Nobody's answers are in it yet.
          { ...session, accountId },
    )

  const shownClient = useRef(session.queryClient)
  useCycleEffect(() => {
    // What the last account has seen leaves the memory, and its requests stop.
    if (shownClient.current !== session.queryClient) shownClient.current.clear()
    shownClient.current = session.queryClient
  }, [session])

  useCycleEffect(() => {
    if (session.accountId === undefined) return
    if (session.accountId === null) {
      openStorage()?.removeItem(PERSISTED_QUERY_STORAGE_KEY)
      return
    }
    return keepQueries(session.queryClient, session.accountId, () =>
      setRestored(session),
    )
  }, [session])

  return (
    <TanstackQueryClientProvider client={session.queryClient}>
      <IsRestoringProvider
        key={session.generation}
        value={restored !== session}
      >
        {children}
      </IsRestoringProvider>
    </TanstackQueryClientProvider>
  )
}
