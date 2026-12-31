'use client'

import { useAuth } from '@clerk/nextjs'
import { type DehydratedState, HydrationBoundary } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { isAccountMarkedDeleted } from '@/lib/deletedAccountMark'

/**
 * Puts what the server read for this page into the query cache, but only for the account it was
 * read for.
 *
 * The page stays open when another tab changes the account. Its server data would otherwise go into
 * the new account's cache. Mounted by the `/home` page.
 * @param accountId - Clerk's user id on the server, or null when nobody was signed in.
 * @param state - The dehydrated queries, or undefined when the server could not read them.
 * @example <AccountHydration accountId={userId} state={state}><DashboardContent /></AccountHydration>
 */
export function AccountHydration({
  accountId,
  state,
  children,
}: {
  accountId: string | null
  state: DehydratedState | undefined
  children: ReactNode
}) {
  const { isLoaded, userId } = useAuth()
  const isOwn = isLoaded && Boolean(userId) && userId === accountId
  // This page may have been on its way while another tab deleted the account.
  const isDeleted = isOwn && isAccountMarkedDeleted(userId ?? '')
  return (
    <HydrationBoundary state={isOwn && !isDeleted ? state : undefined}>
      {children}
    </HydrationBoundary>
  )
}
