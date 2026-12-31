'use client'

import { useAuth } from '@clerk/nextjs'
import type { DashboardTheme } from '@corelive/desktop-contract/dashboard-appearance'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTheme } from 'next-themes'
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  type ReactNode,
} from 'react'
import { toast } from 'sonner'

import {
  THEME_OWNER_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '@/lib/constants/theme'
import { createClient } from '@/lib/orpc/create-client'
import { normalizeThemePreference } from '@/lib/themes/registry'

const appearance = createClient().dashboardAppearance
const AccountThemeWriter = createContext<((value: string) => void) | undefined>(
  undefined,
)

/** Supplies the account writer to the sidebar and Settings when the dashboard has a verified user.
 * @example const saveAccountTheme=useDashboardThemeWriter()
 */
export function useDashboardThemeWriter() {
  return useContext(AccountThemeWriter)
}

/** What happened to the last theme that a person chose here. */
export type ThemeSaveStatus =
  'idle' | 'pending' | 'paused' | 'success' | 'error'

const AccountThemeStatus = createContext<ThemeSaveStatus>('idle')

/** Tells the Theme section of Settings whether the account has the choice.
 * @example const status = useDashboardThemeStatus() // => 'success'
 */
export function useDashboardThemeStatus(): ThemeSaveStatus {
  return useContext(AccountThemeStatus)
}

/** Imports a browser's previous preference when this account has no saved theme.
 * A previous account's color selection must not initialize the next person's account.
 * @example const firstTheme=legacyBrowserTheme(userId)
 */
function legacyBrowserTheme(userId: string): DashboardTheme {
  try {
    const prior = window.localStorage.getItem(THEME_OWNER_STORAGE_KEY)
    return prior && prior !== userId
      ? 'system'
      : normalizeThemePreference(
          window.localStorage.getItem(THEME_STORAGE_KEY) ?? 'system',
        )
  } catch {
    return 'system'
  }
}

/** Loads one signed-in user's theme and orders rapid picker changes for that account.
 * @example <BoundAppearance userId={userId}>{children}</BoundAppearance>
 */
function BoundAppearance({
  userId,
  children,
}: {
  userId: string
  children: ReactNode
}) {
  const { theme, setTheme } = useTheme()
  const queryClient = useQueryClient()
  const key = ['dashboardAppearance', userId] as const
  const saved = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const previous = await appearance.get(
        { expectedAccountId: userId },
        { signal },
      )
      if (previous.theme !== null) return previous
      // The server inserts only if unset. Another browser or agent may already have picked a theme.
      return appearance.set(
        {
          theme: legacyBrowserTheme(userId),
          initializeOnly: true,
          expectedAccountId: userId,
        },
        { signal },
      )
    },
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
  })
  const choice = useMutation({
    scope: { id: 'dashboardAppearance-' + userId },
    mutationFn: async (newTheme: DashboardTheme) =>
      appearance.set({ theme: newTheme, expectedAccountId: userId }),
    onSuccess: (result) => queryClient.setQueryData(key, result),
    onError: () => {
      toast.error(
        saved.data
          ? 'The theme could not be saved, so your old one is back. Choose it again.'
          : 'The theme could not be saved. It stays only until you leave this page.',
      )
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: key, exact: true })
    },
  })
  const visibleTheme = choice.isPending ? choice.variables : saved.data?.theme
  const applyAccountTheme = useEffectEvent((value: DashboardTheme) => {
    if (value !== theme) setTheme(value)
  })
  useEffect(() => {
    if (!visibleTheme) return
    // Storage can be disabled in a browser; the authenticated account still owns the preference.
    try {
      window.localStorage.setItem(THEME_OWNER_STORAGE_KEY, userId)
    } catch {
      /* Browser storage is optional. */
    }
    // A successful refetch can restore the same saved value after a different tab abandoned its save.
    applyAccountTheme(visibleTheme)
  }, [userId, visibleTheme, saved.dataUpdatedAt])

  return (
    <AccountThemeWriter.Provider
      value={(value) => {
        const selected = normalizeThemePreference(value)
        if (selected !== theme) setTheme(selected)
        choice.mutate(selected)
      }}
    >
      <AccountThemeStatus.Provider
        // A paused save waits for the connection, for as long as that takes.
        value={choice.isPaused ? 'paused' : choice.status}
      >
        {children}
      </AccountThemeStatus.Provider>
    </AccountThemeWriter.Provider>
  )
}

/** Binds the ordinary dashboard theme picker to the signed-in account, preserving signed-out appearance.
 * @example <DashboardAppearanceProvider>{children}</DashboardAppearanceProvider>
 */
export function DashboardAppearanceProvider({
  children,
}: {
  children: ReactNode
}) {
  const { userId, isLoaded } = useAuth()
  return isLoaded && userId ? (
    <BoundAppearance key={userId} userId={userId}>
      {children}
    </BoundAppearance>
  ) : (
    <>{children}</>
  )
}
