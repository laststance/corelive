'use client'

import { PageHeader } from '@/app/(main)/_components/PageHeader'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import {
  HOME_SSR_HINT_COOKIE_MAX_AGE_SECONDS,
  HOME_TIMEZONE_COOKIE_NAME,
} from '@/lib/constants/home'
import { cn } from '@/lib/utils'

import { Dashboard } from './Dashboard'

/** DESIGN.md's 1180px content width plus the 16px gutter on each side. */
const CONTENT_WIDTH_CLASS = 'mx-auto w-full max-w-[1212px]'

/** Persists the browser IANA zone when Dashboard opens so the NEXT SSR prefetch builds the exact heatmap key this client reads (first-ever visit falls back to geo/server guessing). @returns Nothing after writing the year-lived cookie. @example `persistViewerTimeZoneCookie() // document.cookie gains "corelive-tz=Asia%2FTokyo"` */
function persistViewerTimeZoneCookie(): void {
  const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  document.cookie = `${HOME_TIMEZONE_COOKIE_NAME}=${encodeURIComponent(viewerTimeZone)}; path=/; max-age=${HOME_SSR_HINT_COOKIE_MAX_AGE_SECONDS}; samesite=lax`
}

/**
 * Renders the Dashboard heading and its hydrated content. The /home route mounts it
 * inside the shared sidebar layout.
 * @example <DashboardContent />
 */
export const DashboardContent = function DashboardContent() {
  // Persist the viewer's zone so the next server prefetch hydrates the exact
  // heatmap key this browser reads.
  useInitialEffect(persistViewerTimeZoneCookie)

  return (
    <>
      <PageHeader title="Dashboard" containerClassName={CONTENT_WIDTH_CLASS} />
      <div
        className={cn('flex flex-1 flex-col gap-4 p-4', CONTENT_WIDTH_CLASS)}
      >
        <Dashboard />
      </div>
    </>
  )
}
