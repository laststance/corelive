'use client'

import { useAuth } from '@clerk/nextjs'
import type { DashboardTheme } from '@corelive/desktop-contract/dashboard-appearance'
import {
  readThemeChoice,
  toStoredTheme,
} from '@corelive/live-editor/themes/choice'
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { usePathname } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  type ReactNode,
} from 'react'
import { toast } from 'sonner'
import { match } from 'ts-pattern'

import {
  THEME_OWNER_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '@/lib/constants/theme'
import { createClient } from '@/lib/orpc/create-client'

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
  | 'idle'
  | 'pending'
  | 'paused'
  | 'success'
  /** The theme from before is back. */
  | 'error'
  /** The account's theme never loaded, so the choice stays on screen until the page is left. */
  | 'error-kept'

const AccountThemeStatus = createContext<ThemeSaveStatus>('idle')

/** Tells the Theme section of Settings whether the account has the choice.
 * @example const status = useDashboardThemeStatus() // => 'success'
 */
export function useDashboardThemeStatus(): ThemeSaveStatus {
  return useContext(AccountThemeStatus)
}

const RetryAccountTheme = createContext<(() => void) | null>(null)

/** Sends the theme that could not be saved once more. The Theme section of Settings offers it.
 * @returns Null while nothing has failed.
 * @example const retry = useDashboardThemeRetry()
 */
export function useDashboardThemeRetry(): (() => void) | null {
  return useContext(RetryAccountTheme)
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
      : toStoredTheme(
          readThemeChoice(window.localStorage.getItem(THEME_STORAGE_KEY)),
        )
  } catch {
    return 'system'
  }
}

/** Binds the ordinary dashboard theme picker to the signed-in account, and orders rapid changes of it. A person who
 * is signed out keeps the appearance of this browser.
 *
 * Clerk names the account some time after the page stands there. Everything around `children` has to be the same
 * before and after that, because React builds a page anew when its parents change, and the page forgets what it has
 * said and where the keyboard stands. When the account changes, `QueryClientProvider` starts anew.
 * @example <DashboardAppearanceProvider>{children}</DashboardAppearanceProvider>
 */
export function DashboardAppearanceProvider({
  children,
}: {
  children: ReactNode
}) {
  const { userId } = useAuth()
  const pathname = usePathname()
  const { theme, setTheme } = useTheme()
  const queryClient = useQueryClient()
  const key = ['dashboardAppearance', userId] as const
  const saved = useQuery({
    queryKey: key,
    queryFn: userId
      ? async ({ signal }) => {
          const previous = await appearance.get(
            { expectedAccountId: userId, knowsPalettesThatFollow: true },
            { signal },
          )
          if (previous.theme !== null) return previous
          // The server inserts only if unset. Another browser or agent may already have picked a theme.
          return appearance.set(
            {
              theme: legacyBrowserTheme(userId),
              initializeOnly: true,
              expectedAccountId: userId,
              knowsPalettesThatFollow: true,
            },
            { signal },
          )
        }
      : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
  })
  const choice = useMutation({
    scope: { id: 'dashboardAppearance-' + userId },
    mutationFn: async (newTheme: DashboardTheme) => {
      // "Try again" in a message can outlive the account, and no other one may get its theme.
      if (!userId) throw new Error('Nobody is signed in')
      return appearance.set({
        theme: newTheme,
        expectedAccountId: userId,
        knowsPalettesThatFollow: true,
      })
    },
    onSuccess: (result) => queryClient.setQueryData(key, result),
    onError: (_error, failedTheme) => {
      // Settings says it beside the palettes. The account menu can change the theme on every page.
      if (pathname === '/settings') return
      toast.error(
        saved.data
          ? 'The theme could not be saved, so your old one is back.'
          : 'The theme could not be saved. It stays only until you leave this page.',
        { action: { label: 'Try again', onClick: () => save(failedTheme) } },
      )
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: key, exact: true })
    },
  })
  /** Shows a theme at once and sends it to the account. */
  const save = (value: DashboardTheme): void => {
    if (value !== theme) setTheme(value)
    choice.mutate(value)
  }
  // The answer can get lost after the account has the theme; the next read tells.
  const hasFailed = choice.isError && saved.data?.theme !== choice.variables
  const visibleTheme = choice.isPending ? choice.variables : saved.data?.theme
  const applyAccountTheme = useEffectEvent((value: DashboardTheme) => {
    if (value !== theme) setTheme(value)
  })
  useEffect(() => {
    if (!userId || !visibleTheme) return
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
      value={
        userId
          ? (value): void => save(toStoredTheme(readThemeChoice(value)))
          : undefined
      }
    >
      <AccountThemeStatus.Provider
        // A paused save waits for the connection, for as long as that takes.
        value={match({
          isPaused: choice.isPaused,
          hasFailed,
          hasSaved: saved.data !== undefined,
        })
          .with({ isPaused: true }, () => 'paused' as const)
          .with({ hasFailed: true, hasSaved: true }, () => 'error' as const)
          .with({ hasFailed: true }, () => 'error-kept' as const)
          .otherwise(() => (choice.isError ? 'success' : choice.status))}
      >
        <RetryAccountTheme.Provider
          value={hasFailed ? (): void => save(choice.variables) : null}
        >
          {children}
        </RetryAccountTheme.Provider>
      </AccountThemeStatus.Provider>
    </AccountThemeWriter.Provider>
  )
}
