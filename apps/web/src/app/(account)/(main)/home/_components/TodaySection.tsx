'use client'

import { ORPCError } from '@orpc/client'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { Suspense, useRef } from 'react'
import { match } from 'ts-pattern'

import { openHelp } from '@/app/(account)/(main)/_components/PageHelp'
import { MacDownloadLink } from '@/components/MacDownloadLink'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import type { useHeatmapData } from '@/hooks/useHeatmapData'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { COMPLETED_JOURNAL_INITIAL_OFFSET } from '@/lib/constants/completed'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { formatClockTime } from '@/lib/formatClockTime'
import { getLocalDay } from '@/lib/getLocalDay'
import { getHeatmapIntensityFromCount } from '@/lib/heatmap-intensity'
import { isFocusFree } from '@/lib/isFocusFree'
import { orpc } from '@/lib/orpc/client-query'
import { shiftIsoDate } from '@/lib/shiftIsoDate'
import { getUnfilteredCompletedJournalInput } from '@/lib/utils/getUnfilteredCompletedJournalInput'

import type { CompletedFilterCategory } from './CompletedTodosFilters'
import { describeDayCount } from './describeDayCount'
import { FinishedLineRow } from './FinishedLineRow'
import { getDayState } from './getDayState'
import { HomeSection, HomeSectionHeader } from './HomeSection'
import { INLINE_BUTTON_CLASS } from './inlineButton'
import { readShownCategory } from './shownCategory'

/** More lines would push the year below the first screen; the day dialog has them all. */
const SHOWN_LINES = 5

/** A Mac that is silent for longer than this may not be connected any more. */
const SILENT_MAC_DAYS = 7

/** The way from an account without any finished line to the first one.
 * {@link TodaySection} shows it in place of today's lines.
 * @example <FirstSteps />
 */
function FirstSteps() {
  return (
    <ol className="space-y-5">
      {[
        <div key="get" className="space-y-2.5">
          <p>Put CoreLive on your Mac, and open it.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button asChild>
              <MacDownloadLink>
                <Download aria-hidden="true" />
              </MacDownloadLink>
            </Button>
            <p className="type-small text-muted-foreground">
              You have it already? Go on with the next step.
            </p>
          </div>
        </div>,
        <p key="write">
          Write one thing and press <Kbd>⌘</Kbd> <Kbd>Enter</Kbd>. That is a
          finished line.
        </p>,
        <p key="connect">
          Open Settings ▸ Account in CoreLive, sign in with this account, and
          press Connect this Mac. Your finished lines come here.
        </p>,
      ].map((step, index) => (
        <li key={step.key} className="flex gap-3">
          <span
            aria-hidden="true"
            className="flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs tabular-nums"
          >
            {index + 1}
          </span>
          <div className="min-w-0 type-body leading-6">{step}</div>
        </li>
      ))}
    </ol>
  )
}

/**
 * The first answer of the Dashboard: what the person finished today, in their own words.
 *
 * {@link Dashboard} puts it above the year. The lines come from the first page of the unfiltered
 * journal, which the server sends with the page, so a search in the address does not empty it. The
 * number comes from the year, because the page holds ten lines at most.
 * @param today - What {@link useToday} knows.
 * @param onOpenDay - Opens the dialog of a day.
 * @param onRetryAll - Set when nothing on the page could load; one button then stands for all of them.
 * @param categories - With them, it says that it goes on showing all of them while the page shows one.
 * @example <TodaySection today={useToday(activity)} onOpenDay={openDay} />
 */
export function TodaySection({
  today: { day, journal, lines, count, isCountExact, lastDay, ...today },
  onOpenDay,
  onRetryAll,
  categories,
}: {
  today: ReturnType<typeof useToday>
  onOpenDay: (day: string) => void
  onRetryAll?: () => void
  categories?: readonly CompletedFilterCategory[]
}) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const isLoaded = journal.data !== undefined
  const isOutdated = journal.isError || today.isOffline
  /** Asks again, and keeps the keyboard in this section when the button goes away. */
  const retry = async (button: HTMLButtonElement): Promise<void> => {
    if (journal.isFetching) return
    if (onRetryAll) onRetryAll()
    const result = await journal.refetch({ cancelRefetch: false })
    if (result.isSuccess && isFocusFree(button)) headingRef.current?.focus()
  }

  return (
    <HomeSection aria-labelledby="today-heading" aria-busy={!isLoaded}>
      <HomeSectionHeader
        title={
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2
              id="today-heading"
              ref={headingRef}
              tabIndex={-1}
              className="rounded-sm type-h3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Today
            </h2>
            {today.isNewAccount ? null : (
              <Suspense>
                <TodayScope categories={categories} />
              </Suspense>
            )}
          </div>
        }
        description={
          <>
            {/* Everybody else knows it. */}
            {today.isNewAccount ? (
              <span className="block text-pretty">
                You write lines in CoreLive on your Mac. Each one that you
                finish shows up here.
              </span>
            ) : null}
            <time dateTime={day}>
              {formatCalendarDay(day, 'longWithWeekday')}
            </time>
            {today.isOffline && lines.length > 0 ? (
              // In the place of the sentence below, so nothing moves.
              <span role="status" className="max-sm:block">
                <span aria-hidden="true" className="max-sm:hidden">
                  {' · '}
                </span>
                You are offline. These are the last loaded lines.
              </span>
            ) : today.lastReceivedAt ? (
              <LastReceived at={today.lastReceivedAt} day={day} />
            ) : null}
            {/* The second line that a phone will need. */}
            {today.isYearLoading ? (
              <span aria-hidden="true" className="block sm:hidden">
                {'\u00A0'}
              </span>
            ) : null}
          </>
        }
        actions={
          count > SHOWN_LINES ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenDay(day)}
            >
              {isCountExact ? `Show all ${count}` : 'Show all'}
            </Button>
          ) : null
        }
      />
      {match({
        isNewAccount: today.isNewAccount,
        isLoaded,
        isOutdated,
        isOffline: today.isOffline,
        hasLines: lines.length > 0,
        isCounted: count > 0,
      })
        .with({ isNewAccount: true }, () => (
          <>
            <p className="type-h2">Your first finished line shows up here.</p>
            <FirstSteps />
          </>
        ))
        .with({ isLoaded: true, hasLines: true }, () => (
          <>
            <TodayCount count={count} isExact={isCountExact} />
            {isOutdated && !today.isOffline ? (
              <TodayUnavailable
                journal={journal}
                hasLines
                onRetry={(button) => void retry(button)}
              />
            ) : null}
            <ul className="divide-y border-t">
              {today.shownLines.map((entry) => (
                <li key={`${entry.source}-${entry.id}`}>
                  <FinishedLineRow entry={entry} />
                </li>
              ))}
            </ul>
          </>
        ))
        // The number can be here a moment before its lines.
        .with({ isLoaded: true, isCounted: true, isOutdated: false }, () => (
          <>
            <TodayCount count={count} isExact />
            <p role="status" className="text-sm text-muted-foreground">
              The lines are on their way.
            </p>
          </>
        ))
        // An old answer without a line of today does not mean that there is none.
        .with({ isLoaded: true, isOutdated: true, isOffline: true }, () => (
          <OpenDay isOffline lastDay={lastDay} onOpenDay={onOpenDay} />
        ))
        .with({ isOutdated: true }, () => (
          <TodayUnavailable
            journal={journal}
            isOffline={today.isOffline}
            isEverything={onRetryAll !== undefined}
            onRetry={(button) => void retry(button)}
          />
        ))
        .with({ isLoaded: true }, () => (
          <OpenDay lastDay={lastDay} onOpenDay={onOpenDay} />
        ))
        .otherwise(() => (
          <TodayPlaceholder />
        ))}
    </HomeSection>
  )
}

/** Says that Today has every category, while Activity and the Journal show one. It stands beside the heading, where
 * nothing has to move for it.
 * @example <TodayScope categories={categories} />
 */
function TodayScope({
  categories,
}: {
  categories: readonly CompletedFilterCategory[] | undefined
}) {
  return readShownCategory(useSearchParams(), categories) ? (
    <p className="type-small text-muted-foreground">in all categories</p>
  ) : null
}

/**
 * Puts together what the journal and the year know about today.
 * {@link Dashboard} calls it, because the sections below also need to know whether anything loaded.
 * @example const { count, lines } = useToday(activity)
 */
export function useToday(activity: ReturnType<typeof useHeatmapData>) {
  const day = useLocalDayKey()
  const isClerkQueryReady = useClerkQueryReady()
  const journal = useInfiniteQuery({
    ...orpc.completed.journal.infiniteOptions({
      input: getUnfilteredCompletedJournalInput,
      initialPageParam: COMPLETED_JOURNAL_INITIAL_OFFSET,
      getNextPageParam: (lastPage) => lastPage.nextOffset,
    }),
    enabled: isClerkQueryReady,
  })
  const newestPage = journal.data?.pages[0]
  const newest = newestPage?.entries ?? []
  const lines = newest.filter(
    ({ completedAt }) => getLocalDay(completedAt) === day,
  )
  const countInYear = activity.isCurrentDay
    ? (activity.dataByDate.get(day)?.count ?? 0)
    : 0

  return {
    day,
    journal,
    lines,
    /** The rows that Today has on the page; the journal goes on with the next one. */
    shownLines: lines.slice(0, SHOWN_LINES),
    // One of the two answers can be a moment older than the other.
    count: Math.max(lines.length, countInYear),
    // Without the year, a page full of today's lines says nothing about the ones after it.
    isCountExact:
      activity.isCurrentDay ||
      lines.length < newest.length ||
      newestPage?.hasMore !== true,
    lastDay: newest[0] ? getLocalDay(newest[0].completedAt) : null,
    lastReceivedAt: activity.lastReceivedAt,
    isYearLoading: activity.isLoading,
    // A refresh asks for the year first and for the journal only when the year has changed, so without a
    // connection the year knows it, and Activity says it in the same moment.
    isOffline: activity.isPaused || journal.isPaused,
    isNewAccount:
      newestPage?.total === 0 && activity.hasData && activity.total === 0,
  }
}

/** Says when the newest line arrived, so an empty evening can be told from a Mac that sent nothing. After
 * {@link SILENT_MAC_DAYS} it leads to the answer in Help.
 * @param at - ISO time of the server.
 * @param day - Today, whose date does not need to be named.
 * @example <LastReceived at="2026-12-31T06:52:00.000Z" day="2026-12-31" />
 */
function LastReceived({ at, day }: { at: string; day: string }) {
  const instant = new Date(at)
  const receivedDay = getLocalDay(instant)
  const prefix =
    receivedDay === day ? '' : `${formatCalendarDay(receivedDay, 'short')}, `
  return (
    <span className="max-sm:block">
      <span aria-hidden="true" className="max-sm:hidden">
        {' · '}
      </span>
      Your Mac last sent a line {receivedDay === day ? 'at ' : 'on '}
      <time dateTime={at}>{`${prefix}${formatClockTime(instant)}`}</time>
      {receivedDay < shiftIsoDate(day, -SILENT_MAC_DAYS) ? (
        <>
          {'. '}
          <Button
            type="button"
            variant="link"
            className={INLINE_BUTTON_CLASS}
            onClick={() => openHelp('arrival')}
          >
            Why do my lines not arrive?
          </Button>
        </>
      ) : null}
    </span>
  )
}

/** How many lines such a day has, by the levels of the heatmap. One line needs no words. */
const DAY_LEVELS_IN_WORDS = ['0', '1', '2 or 3', '4 to 6', '7 or more'] as const

/** The number of today with the color and the name of such a day.
 * @param isExact - False while only the first lines are known.
 * @example <TodayCount count={5} isExact />
 */
function TodayCount({ count, isExact }: { count: number; isExact: boolean }) {
  const state = getDayState(count, true)
  const level = getHeatmapIntensityFromCount(count)
  return (
    <p
      aria-live="polite"
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 type-h2"
    >
      {isExact ? describeDayCount(count) : `${count} or more finished lines`}
      <span className="flex items-center gap-2 type-body text-muted-foreground">
        <span
          aria-hidden="true"
          className="size-3.5 rounded-[3px] border"
          style={{ backgroundColor: state.bandToken }}
        />
        <span>{state.name}</span>
        {isExact && count > 1 ? (
          <span className="max-[360px]:hidden">
            ({DAY_LEVELS_IN_WORDS[level]} lines)
          </span>
        ) : null}
      </span>
    </p>
  )
}

/** A day without a line yet, and the way to the last day that has one.
 *
 * When the connection goes, the same places say that, and the section keeps its height. Nobody knows then whether a Mac
 * has sent a line since.
 * @example <OpenDay lastDay="2026-12-29" onOpenDay={openDay} />
 */
function OpenDay({
  isOffline = false,
  lastDay,
  onOpenDay,
}: {
  isOffline?: boolean
  lastDay: string | null
  onOpenDay: (day: string) => void
}) {
  const last = lastDay
    ? `Your last finished line is from ${formatCalendarDay(lastDay, 'longWithWeekday')}.`
    : ''
  const open = [
    `The day is still open. ${last}`,
    'Lines from your Mac show up here by themselves while CoreLive is connected.',
  ]
  return (
    <>
      <p aria-live="polite" className="type-h2">
        {isOffline ? 'Today is not up to date' : 'Nothing finished yet today'}
      </p>
      <div className="space-y-3 text-sm text-muted-foreground">
        {isOffline ? (
          <p
            // Nobody sees or hears this copy. It lies below the text and gives it the height of the one that it replaces.
            data-room={open.join('\n')}
            className="grid max-w-prose *:[grid-area:1/1] before:invisible before:whitespace-pre-line before:content-[attr(data-room)] before:[grid-area:1/1]"
          >
            <span>
              <span role="status" className="block">
                You are offline. Today shows up when you are back online.
              </span>
              {last}
            </span>
          </p>
        ) : (
          <p className="max-w-prose whitespace-pre-line">{open.join('\n')}</p>
        )}
        {lastDay ? (
          <Button
            type="button"
            variant="outline"
            className="text-foreground"
            onClick={() => onOpenDay(lastDay)}
          >
            Open that day
          </Button>
        ) : null}
      </div>
    </>
  )
}

/** Today could not be read, now or for as long as the browser is offline.
 * @param isOffline - The browser has no connection, and the page asks again by itself when it is back.
 * @param hasLines - Lines from the last answer are on screen below.
 * @param isEverything - Nothing else on the page could load either.
 * @example <TodayUnavailable journal={journal} onRetry={retry} />
 */
function TodayUnavailable({
  journal,
  isOffline = false,
  hasLines = false,
  isEverything = false,
  onRetry,
}: {
  journal: Pick<
    ReturnType<typeof useToday>['journal'],
    'isFetching' | 'error' | 'errorUpdateCount' | 'errorUpdatedAt'
  >
  isOffline?: boolean
  hasLines?: boolean
  isEverything?: boolean
  onRetry: (button: HTMLButtonElement) => void
}) {
  if (isOffline)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        You are offline. Today shows up when you are back online.
      </p>
    )
  const label = isEverything ? 'Retry all' : 'Retry today'
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p role="status" className="text-sm text-muted-foreground">
        {match({
          hasLines,
          isEverything,
          // The server has answered, with an error.
          isAnswered: journal.error instanceof ORPCError,
        })
          .with(
            { hasLines: true },
            () => 'Today could not refresh. These are the last loaded lines.',
          )
          .with(
            { isEverything: true, isAnswered: true },
            () =>
              'CoreLive had a problem. It is not your connection. Nothing was changed.',
          )
          .with(
            { isEverything: true },
            () =>
              'The Dashboard could not reach the server. Check your connection. Nothing was changed.',
          )
          .otherwise(() => 'Today could not load. Nothing was changed.')}
        {/* The same words again would look as if the button did nothing. */}
        {journal.errorUpdateCount > 1
          ? ` Last try: ${formatClockTime(new Date(journal.errorUpdatedAt))}.`
          : null}
      </p>
      <Button
        type="button"
        variant="outline"
        aria-disabled={journal.isFetching}
        onClick={(event) => onRetry(event.currentTarget)}
      >
        {journal.isFetching ? 'Retrying…' : label}
      </Button>
    </div>
  )
}

/** Keeps the room of a day with five lines while today loads, so nothing below jumps.
 * {@link TodaySection} and the first paint of {@link Dashboard} show it.
 * @example <TodayPlaceholder />
 */
export function TodayPlaceholder() {
  return (
    <div aria-hidden="true" className="space-y-5">
      {/* On a very narrow phone the name of the day has a line of its own. */}
      <Skeleton className="h-9 w-56 max-[340px]:h-[58px]" />
      <div className="divide-y border-t">
        {Array.from({ length: SHOWN_LINES }, (_, index) => (
          // The height of one FinishedLineRow, which has a second line on a phone.
          <div
            key={index}
            className="flex h-[67px] items-center gap-3 first:h-[66px] sm:h-[43px] sm:first:h-[42px]"
          >
            <Skeleton className="size-4" />
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="ml-auto h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  )
}
