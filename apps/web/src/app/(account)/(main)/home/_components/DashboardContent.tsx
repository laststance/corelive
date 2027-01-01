'use client'

import { PageHeader } from '@/app/(account)/(main)/_components/PageHeader'
import { HelpTopic } from '@/app/(account)/(main)/_components/PageHelp'
import { PAGE_WIDTH_CLASS } from '@/app/(account)/(main)/_components/pageWidth'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useHasNoLines } from '@/hooks/useHasNoLines'
import {
  HOME_SSR_HINT_COOKIE_MAX_AGE_SECONDS,
  HOME_TIMEZONE_COOKIE_NAME,
} from '@/lib/constants/home'

import { Dashboard } from './Dashboard'
import { JournalSearchButton } from './JournalSearchButton'
import { WriteLineButton } from './WriteLineButton'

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
  const hasNoLines = useHasNoLines()

  return (
    <>
      <PageHeader
        title="Dashboard"
        // A new account has nothing to search yet.
        actions={hasNoLines ? null : <JournalSearchButton />}
        mainAction={<WriteLineButton isQuiet={hasNoLines} />}
        help={
          <>
            <HelpTopic question="What does the ring in some days mean?">
              It marks the fullest day of its month. Press a day to see what you
              finished on it.
            </HelpTopic>
            <HelpTopic question="Where are earlier years, and the last days?">
              Beside Activity: the arrow left goes a year back as soon as you
              have lines that old. 30 days and 7 days show the last days as
              bars, with their categories.
            </HelpTopic>
            <HelpTopic question="What does Search look at?">
              The words of your finished lines. Type several words, in any
              order, to find the lines that have all of them. To see one
              category or some weeks, use the lists beside the search field.
              Copy as text takes all lines of the view along.
            </HelpTopic>
            <HelpTopic question="What is EXP+?">
              A page that shows your categories as circles. Each finished line
              counts in its category, and you see what today added.
            </HelpTopic>
            <HelpTopic question="What is Year in review?">
              The sums of your year, in December and January. You can save them
              as an image.
            </HelpTopic>
          </>
        }
        helpGroup={{
          title: 'Categories',
          questions: (
            <>
              <HelpTopic question="What do the numbers beside the categories count?">
                All finished lines of a category, from all years. Press one to
                see its lines in the Journal.
              </HelpTopic>
              <HelpTopic question="How do I rename, move or delete a category?">
                Press Manage categories, then the category. Everything about it
                is there, and Save keeps it.
              </HelpTopic>
              <HelpTopic question="What happens to the lines of a deleted category?">
                They go to another category that you choose. Nothing is deleted
                with it, and Undo brings the category back with its lines.
              </HelpTopic>
            </>
          ),
        }}
      />
      <div className={PAGE_WIDTH_CLASS}>
        <Dashboard />
      </div>
    </>
  )
}
