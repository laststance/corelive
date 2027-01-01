import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ChevronRight, Search } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import type * as React from 'react'
import { Suspense, useMemo, useRef, useState } from 'react'
import type { DateRange } from 'react-day-picker'
import { match } from 'ts-pattern'

import { MacDownloadLink } from '@/components/MacDownloadLink'
import { collectLines } from '@/components/settings/collectLines'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import {
  COMPLETED_JOURNAL_PAGE_SIZE,
  COMPLETED_JOURNAL_SEARCH_MAX_LENGTH,
} from '@/lib/constants/completed'
import { LOCAL_DAY_QUERY_ANCHOR_TIME } from '@/lib/constants/date'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { isFocusFree } from '@/lib/isFocusFree'
import { orpc } from '@/lib/orpc/client-query'
import {
  JOURNAL_ELEMENT_ID,
  JOURNAL_SEARCH_ELEMENT_ID,
} from '@/lib/showJournal'
import { splitSearchWords } from '@/lib/splitSearchWords'
import { cn } from '@/lib/utils'
import { resolveCompletedJournalDateRange } from '@/lib/utils/resolveCompletedJournalDateRange'
import {
  CompletedJournalSearchSchema,
  type DayDetailTask,
} from '@/server/schemas/completed'

import { CompletedJournalRow, getJournalRowId } from './CompletedJournalRow'
import {
  CompletedTodosFilters,
  type CompletedFilterCategory,
} from './CompletedTodosFilters'
import { CopyLinesButton } from './CopyLinesButton'
import { describeDayCount } from './describeDayCount'
import { describeScope } from './describePeriod'
import { groupEntriesByDay } from './groupEntriesByDay'
import { HomeSection, HomeSectionHeader } from './HomeSection'
import { INLINE_BUTTON_CLASS } from './inlineButton'
import {
  readJournalLink,
  readJournalPeriod,
  updateJournalUrl,
} from './journalLink'
import { OpenCoreLive } from './OpenCoreLive'
import { openDay } from './openDay'
import { useJournalLinkFocus } from './useJournalLinkFocus'
import { useJournalPagination } from './useJournalPagination'
import { useMarkedSearch } from './useMarkedSearch'

interface CompletedTodosProps {
  /** Dashboard categories, or undefined until the category list is available. */
  categories: readonly CompletedFilterCategory[] | undefined
  /** How many lines a whole day has; the loaded rows can end in the middle of one. */
  countByDay?: (day: string) => number | undefined
  /** One "Retry all" above stands for the journal too. */
  isRetriedAbove?: boolean
  /** Day of the oldest finished line, or null while it is not known. */
  firstDay?: string | null
  /** Rows that stand on the page already, in Today; without a filter they are not repeated. See {@link getJournalRowId}. */
  rowsAbove?: ReadonlySet<string>
}

/** A field that stays empty this long is a wish to see everything again. */
const EMPTY_SHOWS_ALL_AFTER_MS = 1_000

/** Stands for a journal that begins with the newest line. */
const NO_ROWS: ReadonlySet<string> = new Set()

/** What a search without a result looked at, and what not. */
const SEARCHED_TEXT =
  'The search reads the words of the lines, not the names of categories.'

/** Connects the search field with the reason why its text cannot be searched. */
const SEARCH_ERROR_ID = 'journal-search-error'

/**
 * The name of the journal, how many lines it shows, and a way out of a narrowed category.
 * {@link CompletedTodosContent} puts it into the header of the section.
 * @param data - The loaded pages, or undefined until the first one arrives.
 * @param isFiltered - Whether a period, category or search narrows the journal.
 * @param narrowedCategoryName - A category that a period or a search narrows further.
 * @param onShowWholeCategory - Drops the period and the search.
 * @param children - What can be done with these lines.
 * @example <JournalHeading data={data} isFiltered={false} onShowWholeCategory={showAll} />
 */
function JournalHeading({
  data,
  isFiltered,
  narrowedCategoryName,
  onShowWholeCategory,
  children,
}: {
  data: ReturnType<typeof useJournalPagination>['query']['data']
  isFiltered: boolean
  narrowedCategoryName?: string
  onShowWholeCategory: () => void
  children?: React.ReactNode
}) {
  const total = data?.pages[0]?.total
  return (
    <div className="flex flex-wrap items-baseline gap-x-3">
      <h2 id="journal-heading" className="type-h3">
        Journal
      </h2>
      {total === undefined ? null : (
        <p
          aria-live="polite"
          className="type-small text-muted-foreground tabular-nums"
        >
          {`${describeDayCount(total)} ${isFiltered ? 'found' : 'in all'}`}
        </p>
      )}
      {narrowedCategoryName ? (
        <button
          type="button"
          className="cursor-pointer rounded-sm type-small underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
          onClick={onShowWholeCategory}
        >
          Show all in {narrowedCategoryName}
        </button>
      ) : null}
      {children}
    </div>
  )
}

/** The search of the journal; it asks the server only when it is submitted.
 *
 * The old lines stand there until then. So its button says "Search" as soon as the field holds another word.
 * @param applied - The search that hides lines right now, or nothing. The field can show something else already.
 * @param errorId - Element that says why the text cannot be searched.
 * @example <JournalSearch value="milk" applied="" isInvalid={false} onChange={setText} onClear={showAll} onSubmit={applySearch} />
 */
function JournalSearch({
  ref,
  value,
  applied,
  isInvalid,
  errorId,
  onChange,
  onClear,
  onSubmit,
}: {
  ref: React.Ref<HTMLInputElement>
  value: string
  applied: string
  isInvalid: boolean
  errorId?: string
  onChange: (value: string) => void
  onClear: () => void
  onSubmit: (value: string) => void
}) {
  useCycleEffect(() => {
    // An empty field that still hides lines would lie. Who types another word does it before the time is up.
    if (value.trim() !== '' || applied === '') return
    const timer = setTimeout(onClear, EMPTY_SHOWS_ALL_AFTER_MS)
    return (): void => clearTimeout(timer)
  }, [value, applied, onClear])
  const isUnsent = value.trim() !== '' && value.trim() !== applied
  return (
    <form
      role="search"
      aria-label="Finished lines"
      className="relative min-w-0 flex-1 basis-56"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit(value)
      }}
    >
      <Input
        ref={ref}
        id={JOURNAL_SEARCH_ELEMENT_ID}
        type="search"
        className={isUnsent ? 'pr-22' : 'pr-10 pointer-coarse:pr-12'}
        aria-label="Search finished lines"
        aria-invalid={isInvalid || undefined}
        aria-describedby={errorId}
        placeholder="Words in your lines"
        autoComplete="off"
        maxLength={COMPLETED_JOURNAL_SEARCH_MAX_LENGTH}
        value={value}
        onChange={({ target, nativeEvent }) => {
          onChange(target.value)
          // The x of the field and Escape empty it at once and name no way of typing. That is a wish to
          // see everything again; somebody who deletes letter by letter mostly types another word.
          const isTyped =
            nativeEvent instanceof InputEvent && nativeEvent.inputType !== ''
          if (target.value === '' && !isTyped) onClear()
        }}
      />
      {/* One button with two faces, so that the keyboard stays on it after a press. */}
      <Button
        type="submit"
        variant={isUnsent ? 'default' : 'ghost'}
        size={isUnsent ? 'sm' : 'icon'}
        title="Search (Enter)"
        aria-label="Search"
        className={cn(
          'absolute',
          isUnsent
            ? 'inset-y-1 right-1 h-auto pointer-coarse:inset-y-0 pointer-coarse:right-0'
            : 'inset-y-0 right-0 h-full text-muted-foreground',
        )}
      >
        {isUnsent ? 'Search' : <Search aria-hidden="true" />}
      </Button>
    </form>
  )
}

/** One quiet message in place of the rows: nothing found, offline, or a link that does not fit.
 * @example <JournalMessage role="status">This category is gone.</JournalMessage>
 */
function JournalMessage(props: React.ComponentProps<'p'>) {
  return <p {...props} className="max-w-prose py-6 type-body" />
}

/** No rows: either the filters hide them, or the account has none yet.
 * {@link CompletedTodosContent} shows it below the filters.
 * @param scope - The category and the period that the search looked in, or nothing.
 * @param isEmptyCategory - Only a category is chosen, and it has no line at all.
 * @param onSearchEverywhere - Keeps the search and drops the category and the period. "Clear filters" stands above already.
 * @param namedCategory - The category that is called like the search, because that may be what the person wants.
 * @example <JournalEmpty isFiltered search="milk" scope="Work" onSearchEverywhere={widen} … />
 */
function JournalEmpty({
  isFiltered,
  search,
  scope,
  isEmptyCategory,
  onSearchEverywhere,
  namedCategory,
  onShowCategory,
}: {
  isFiltered: boolean
  search: string
  scope: string
  isEmptyCategory: boolean
  onSearchEverywhere: () => void
  namedCategory: CompletedFilterCategory | undefined
  onShowCategory: (categoryId: number) => void
}) {
  if (!isFiltered)
    return (
      <div className="space-y-1 py-6">
        <p className="type-body font-medium">Your year starts here</p>
        <p className="text-sm text-muted-foreground">
          Every line you finish in <MacDownloadLink variant="text" /> is kept
          here with its day.
        </p>
      </div>
    )
  return (
    <div className="space-y-4 py-6">
      <div className="space-y-1">
        <p className="type-body font-medium">
          {search ? 'No finished line matches' : 'No finished lines found'}
        </p>
        <p className="text-sm text-muted-foreground">
          {match({
            hasSearch: search !== '',
            hasManyWords: splitSearchWords(search).length > 1,
            hasScope: scope !== '',
            isEmptyCategory,
          })
            .with(
              { hasManyWords: true, hasScope: true },
              () => `No line ${scope} has all of these words: “${search}”.`,
            )
            .with(
              { hasManyWords: true },
              () =>
                `No line has all of these words: “${search}”. ${SEARCHED_TEXT}`,
            )
            .with(
              { hasSearch: true, hasScope: true },
              () => `“${search}” is not ${scope}.`,
            )
            .with(
              { hasSearch: true },
              () => `“${search}” is in no line. ${SEARCHED_TEXT}`,
            )
            .with(
              { isEmptyCategory: true },
              () =>
                `None ${scope} yet. Finish a line in its note in CoreLive for Mac, and it shows up here.`,
            )
            .otherwise(() => `None ${scope}. Your other lines are still here.`)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {search && scope ? (
          <Button type="button" variant="outline" onClick={onSearchEverywhere}>
            Search everywhere
          </Button>
        ) : null}
        {namedCategory ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => onShowCategory(namedCategory.id)}
          >
            Show the category {namedCategory.name}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/** The first rows did not come; the button tries again.
 * {@link CompletedTodosContent} shows it only while no row is on screen.
 * @example <JournalFailure fetchStatus="idle" isRetriedAbove={false} onRetry={retryInitialPage} />
 */
function JournalFailure({
  fetchStatus,
  isRetriedAbove,
  onRetry,
}: {
  fetchStatus: 'fetching' | 'paused' | 'idle'
  isRetriedAbove: boolean
  onRetry: (button: HTMLButtonElement) => void
}) {
  if (isRetriedAbove && fetchStatus !== 'paused')
    return (
      <p className="py-2 text-sm text-muted-foreground">
        The journal could not load either.
      </p>
    )
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-6">
      <p role="status" className="type-body">
        {match(fetchStatus)
          .with(
            'paused',
            () => 'The journal will retry when you’re back online.',
          )
          .with('fetching', () => 'Retrying journal…')
          .with(
            'idle',
            () => 'The journal could not load. Nothing was changed.',
          )
          .exhaustive()}
      </p>
      <Button
        type="button"
        variant="outline"
        aria-disabled={fetchStatus !== 'idle'}
        onClick={(event) => onRetry(event.currentTarget)}
      >
        Retry journal
      </Button>
    </div>
  )
}

/** What stands below the last loaded row: more on the way, a retry, a lost connection, or the end.
 * @param pagination - Loads the next page when the mark at the end comes into view.
 * @param isLong - Whether there was more than one page, so that the end is worth a word.
 * @example <JournalEnd pagination={pagination} isLong isFiltered={false} />
 */
function JournalEnd({
  pagination,
  isLong,
  isFiltered,
}: {
  pagination: ReturnType<typeof useJournalPagination>
  isLong: boolean
  isFiltered: boolean
}) {
  const {
    query: { hasNextPage, isFetchingNextPage, fetchStatus },
    retryButtonRef,
    observerRef,
    requestNextPage,
    needsRetry,
  } = pagination
  // The request for the next page is kept until then, so nobody has to press anything.
  const offlineNotice =
    hasNextPage && fetchStatus === 'paused'
      ? 'Older lines load when you are back online.'
      : null
  return (
    <>
      {isFetchingNextPage ? (
        <div className="flex justify-center p-4">
          {needsRetry ? null : (
            <span role="status" className="sr-only">
              Loading more finished lines…
            </span>
          )}
          <div className="size-6 rounded-full border-2 border-primary border-t-transparent motion-safe:animate-spin" />
        </div>
      ) : null}
      {needsRetry ? (
        <div className="flex items-center justify-center gap-3 py-4">
          <p role="status" className="text-sm text-muted-foreground">
            {isFetchingNextPage
              ? 'Loading more finished lines…'
              : (offlineNotice ?? 'More finished lines could not load.')}
          </p>
          <Button
            type="button"
            variant="outline"
            ref={retryButtonRef}
            aria-disabled={fetchStatus !== 'idle'}
            onClick={requestNextPage}
          >
            Retry loading more
          </Button>
        </div>
      ) : null}
      {offlineNotice && !needsRetry ? (
        <p
          role="status"
          className="p-4 text-center text-sm text-muted-foreground"
        >
          {offlineNotice}
        </p>
      ) : null}
      {/* Intersection observer target */}
      {hasNextPage ? <div ref={observerRef} className="h-1" /> : null}
      {!hasNextPage && isLong ? (
        <div className="p-4 text-center text-sm text-muted-foreground">
          {isFiltered
            ? 'That is everything in this view.'
            : 'That is every finished line.'}
        </div>
      ) : null}
    </>
  )
}

/** One day of the journal: its date, which opens the day, how many lines it has, and the loaded ones.
 * @param count - Lines of the whole day, or undefined when the number does not fit the rows.
 * @param countAbove - Lines of the day that stand in Today already, so the number fits the rows here.
 * @example <JournalDay day="2026-12-30" entries={entries} count={5} countAbove={0} />
 */
function JournalDay({
  day,
  entries,
  count,
  countAbove,
}: {
  day: string
  entries: DayDetailTask[]
  count: number | undefined
  countAbove: number
}) {
  const rest = count === undefined ? undefined : count - countAbove
  return (
    <div>
      <div className="flex items-center justify-between gap-4 border-b">
        <h3 className="min-w-0">
          <button
            type="button"
            className="-mx-2 min-h-9 cursor-pointer scroll-mt-20 rounded-md px-2 text-left text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            title="Open this day"
            onClick={() => openDay(day)}
          >
            {formatCalendarDay(day, 'longWithWeekday')}
            <ChevronRight
              aria-hidden="true"
              className="ml-1 inline size-4 text-muted-foreground"
            />
          </button>
        </h3>
        {/* The number can be a moment older than the rows; a smaller one would be wrong. */}
        {rest !== undefined && rest >= entries.length ? (
          <p className="shrink-0 type-small text-muted-foreground tabular-nums">
            {countAbove > 0
              ? `${rest} more finished ${rest === 1 ? 'line' : 'lines'}`
              : describeDayCount(rest)}
          </p>
        ) : null}
      </div>
      <div className="divide-y">
        {entries.map((entry) => (
          // Todo and Completed rows have separate id sequences, so the id alone can repeat.
          <CompletedJournalRow key={getJournalRowId(entry)} entry={entry} />
        ))}
      </div>
    </div>
  )
}

/**
 * The days of the journal, newest first, and what stands below the last one.
 * {@link CompletedTodosContent} shows it when there are lines.
 * @param rowsAbove - Rows that Today shows already. Without a filter they are not repeated; with one the
 *   journal is an answer of its own, so it has every line.
 * @param countByDay - Lines of a whole day. With a filter, that number would not fit the rows.
 * @example <JournalDays entries={entries} isFiltered={false} rowsAbove={rowsAbove} pagination={pagination} />
 */
function JournalDays({
  entries,
  isFiltered,
  rowsAbove,
  countByDay,
  pagination,
}: {
  entries: DayDetailTask[]
  isFiltered: boolean
  rowsAbove: ReadonlySet<string>
  countByDay: CompletedTodosProps['countByDay']
  pagination: ReturnType<typeof useJournalPagination>
}) {
  /** Without a filter, what stands in Today is not repeated. */
  const isAbove = (entry: DayDetailTask): boolean =>
    !isFiltered && rowsAbove.has(getJournalRowId(entry))
  const days = groupEntriesByDay(entries.filter((entry) => !isAbove(entry)))
  const countAbove = new Map(
    groupEntriesByDay(entries.filter(isAbove)).map(([day, { length }]) => [
      day,
      length,
    ]),
  )
  return (
    <div className="space-y-6">
      {days.length === 0 && !pagination.query.hasNextPage ? (
        <p className="py-2 type-body text-muted-foreground">
          Every finished line so far stands in Today.
        </p>
      ) : null}
      {days.map(([day, dayEntries]) => (
        <JournalDay
          key={day}
          day={day}
          entries={dayEntries}
          count={isFiltered ? undefined : countByDay?.(day)}
          countAbove={countAbove.get(day) ?? 0}
        />
      ))}
      <JournalEnd
        pagination={pagination}
        isLong={entries.length > COMPLETED_JOURNAL_PAGE_SIZE}
        isFiltered={isFiltered}
      />
    </div>
  )
}

/** Reads every line of a view for {@link CopyLinesButton}, also the ones that are not loaded yet.
 * @example await readWholeView(queryClient, { search: 'milk' })
 */
async function readWholeView(
  queryClient: QueryClient,
  scope: ReturnType<typeof getJournalScope>,
): Promise<DayDetailTask[]> {
  return collectLines(
    async (page) =>
      queryClient.fetchQuery({
        ...orpc.completed.journal.queryOptions({
          input: { ...scope, ...page },
        }),
        staleTime: 0,
        // Without a connection it would wait for one, and say nothing.
        networkMode: 'always',
        retry: false,
        // The whole history does not belong into the saved cache of the browser.
        gcTime: 0,
      }),
    () => undefined,
  )
}

/**
 * Renders the searchable completion journal on Home and bounds its URL-dependent content.
 * @param props - Loaded categories for the filter bar.
 * @returns The stable Completed Tasks card across loading, error, empty, filtered-empty, and populated states.
 * @example
 * <CompletedTodos categories={categories} />
 */
export function CompletedTodos(props: CompletedTodosProps) {
  return (
    // A viewport of height keeps the journal's top edge reachable while a new filter loads its rows.
    <div className="min-h-svh min-w-0 border-t">
      <Suspense
        fallback={
          <HomeSection aria-busy="true">
            <h2 className="type-h3">Journal</h2>
            <p className="type-small text-muted-foreground">
              Loading finished lines…
            </p>
          </HomeSection>
        }
      >
        <CompletedTodosContent {...props} />
      </Suspense>
    </div>
  )
}

/**
 * The journal of a new account: its place, and what will stand there. There is nothing to search yet.
 * {@link Dashboard} shows it, so that "Journal" and the categories in the sidebar lead somewhere.
 * @example <NewJournal />
 */
export function NewJournal() {
  return (
    <div className="border-t">
      <HomeSection
        id={JOURNAL_ELEMENT_ID}
        tabIndex={-1}
        className="scroll-mt-16 outline-none first:pt-8"
        aria-labelledby="journal-heading"
      >
        <HomeSectionHeader
          title={
            <h2 id="journal-heading" className="type-h3">
              Journal
            </h2>
          }
          description="Every line that you finish is kept here with its day, and you can search all of them."
        />
      </HomeSection>
    </div>
  )
}

/**
 * Turns the period in the address into the dates that the server filters by.
 *
 * The Date instances stay the same between unrelated renders, because they are part of the query key.
 * A new local day moves "This week" and the other relative periods on by itself.
 * @example const { period, dateRange } = useJournalPeriod(searchParams)
 */
function useJournalPeriod(searchParams: Pick<URLSearchParams, 'get'>) {
  const { period, from, to } = readJournalPeriod(searchParams)
  const localDayKey = useLocalDayKey()
  const customDateRange = useMemo(
    (): DateRange | undefined =>
      from && to
        ? {
            from: new Date(`${from}${LOCAL_DAY_QUERY_ANCHOR_TIME}`),
            to: new Date(`${to}${LOCAL_DAY_QUERY_ANCHOR_TIME}`),
          }
        : undefined,
    [from, to],
  )
  const dateRange = useMemo(
    () =>
      resolveCompletedJournalDateRange(
        period,
        new Date(`${localDayKey}${LOCAL_DAY_QUERY_ANCHOR_TIME}`),
        customDateRange,
      ),
    [customDateRange, localDayKey, period],
  )
  return { period, customDateRange, dateRange }
}

/**
 * Asks for the first rows again and keeps the message on screen until an answer is there.
 * {@link CompletedTodosContent} gives it to {@link JournalFailure}.
 * @returns Whether this view is being retried, and the action of the button.
 * @example const { isRetrying, retryInitialPage } = useInitialRetry(pagination, journalRef)
 */
function useInitialRetry(
  pagination: ReturnType<typeof useJournalPagination>,
  journalRef: React.RefObject<HTMLElement | null>,
) {
  const {
    query: { fetchStatus, refetch },
    viewKey,
  } = pagination
  const [retryingView, setRetryingView] = useState<string | null>(null)
  const retryInitialPage = async (button: HTMLButtonElement): Promise<void> => {
    if (fetchStatus !== 'idle') return
    setRetryingView(viewKey)
    try {
      const result = await refetch({ cancelRefetch: false })
      // Keep the reader's place if they moved elsewhere while the request was pending.
      if (result.isSuccess && isFocusFree(button)) {
        journalRef.current?.focus({ preventScroll: true })
      }
    } finally {
      setRetryingView((pending) => (pending === viewKey ? null : pending))
    }
  }

  return { isRetrying: retryingView === viewKey, retryInitialPage }
}

/**
 * The text of the search field, in step with the address.
 *
 * Links and Back/Forward change it. A search that the field itself puts into the address arrives there a moment later,
 * and leaves the letters alone that were typed since.
 * {@link CompletedTodosContent} gives the text to {@link JournalSearch}.
 * @param search - The search in the address.
 * @returns The text, what changes it, and what puts a search into the address together with other changes.
 * @example const { draft, setDraft, send } = useSearchDraft(search)
 */
function useSearchDraft(search: string) {
  const [field, setField] = useState<{
    search: string
    value: string
    /** The search that the field itself put into the address. */
    sent?: string
  }>({ search, value: search })
  if (field.search !== search) {
    setField({ search, value: field.sent === search ? field.value : search })
  }

  const setDraft = (value: string): void =>
    setField((current) => ({ ...current, value }))
  const send = (
    sent: string,
    changes: Parameters<typeof updateJournalUrl>[0] = {},
    value = sent,
  ): void => {
    updateJournalUrl({ search: sent, ...changes })
    setField({ search, value, sent })
  }
  return { draft: field.value, setDraft, send }
}

/** Says what the journal begins with.
 * @param isComplete - Nothing of it stands in Today already.
 * @example describeOrder(false) // => 'Your earlier lines, newest first.'
 */
function describeOrder(isComplete: boolean): string {
  return isComplete ? 'Newest first.' : 'Your earlier lines, newest first.'
}

/** Names only the filters that are set, because every other shape would be another query key.
 * @example getJournalScope(null, true, 'milk', {}) // => { search: 'milk' }
 */
function getJournalScope(
  categoryId: number | null,
  includeSubcategories: boolean,
  search: string,
  dateRange: ReturnType<typeof resolveCompletedJournalDateRange>,
) {
  return {
    ...(categoryId === null ? {} : { categoryId, includeSubcategories }),
    ...(search === '' ? {} : { search }),
    ...dateRange,
  }
}

/** Joins the loaded pages, newest line first. A page from an older saved cache can lack its rows.
 * @example getLoadedEntries(undefined) // => []
 */
function getLoadedEntries(
  data: ReturnType<typeof useJournalPagination>['query']['data'],
): DayDetailTask[] {
  return (
    data?.pages.flatMap((page) =>
      !page || !Array.isArray(page.entries) ? [] : page.entries,
    ) ?? []
  )
}

function CompletedTodosContent({
  categories,
  countByDay,
  firstDay = null,
  rowsAbove = NO_ROWS,
  isRetriedAbove = false,
}: CompletedTodosProps) {
  const journalRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const isClerkQueryReady = useClerkQueryReady()
  const searchParams = useSearchParams()
  const {
    search,
    invalidSearch,
    taskFilter,
    unsupportedFilter,
    unavailableCategory,
    canLoadJournal,
    availableCategories,
    categoryId,
  } = readJournalLink(searchParams, categories)
  const { draft, setDraft, send } = useSearchDraft(search)
  const { period, customDateRange, dateRange } = useJournalPeriod(searchParams)
  const includeSubcategories = searchParams.get('direct') === null

  useJournalLinkFocus(journalRef, search !== '' || taskFilter !== null)

  useMarkedSearch(journalRef, canLoadJournal ? search : '')
  const isFiltered = period !== 'all' || categoryId !== null || search !== ''

  const scope = getJournalScope(
    categoryId,
    includeSubcategories,
    search,
    dateRange,
  )
  const queryClient = useQueryClient()
  const pagination = useJournalPagination(
    scope,
    isClerkQueryReady && canLoadJournal,
    journalRef,
  )
  const {
    query: { data, fetchStatus, isLoading, isError },
    viewKey,
  } = pagination

  const { isRetrying, retryInitialPage } = useInitialRetry(
    pagination,
    journalRef,
  )

  const allEntries = getLoadedEntries(data)

  const applySearch = (value: string): void => {
    const parsed = CompletedJournalSearchSchema.safeParse(value)
    if (parsed.success) send(parsed.data)
  }

  /** Changes a filter, and takes a word along that was typed and not sent. Else the field would show what the list does not do. */
  const narrow = (changes: Parameters<typeof updateJournalUrl>[0]): void => {
    const typed = CompletedJournalSearchSchema.safeParse(draft)
    // A space at the end belongs to the next word.
    if (typed.success && !invalidSearch) send(typed.data, changes, draft)
    else updateJournalUrl(changes)
  }

  const clearFilters = (): void => {
    send('', {
      category: '',
      direct: '',
      filter: '',
      period: '',
      from: '',
      to: '',
    })
    searchInputRef.current?.focus()
  }

  /** Keeps the category and drops what narrows it, so the number in the sidebar comes true. */
  const showWholeCategory = (): void => {
    send('', { direct: '', filter: '', period: '', from: '', to: '' })
    journalRef.current?.focus({ preventScroll: true })
  }

  /** Looks for the same words without the category and the period. */
  const searchEverywhere = (): void => {
    updateJournalUrl({
      category: '',
      direct: '',
      period: '',
      from: '',
      to: '',
    })
    searchInputRef.current?.focus()
  }

  const selectedCategory = availableCategories.find(
    ({ id }) => id === categoryId,
  )
  const journalContent = match({
    invalidSearch,
    unsupportedFilter,
    unavailableCategory,
    waitingForConnection: fetchStatus === 'paused' && data === undefined,
    hasEntries: allEntries.length > 0,
    // A failed background refetch keeps the already-loaded history on screen;
    // the error block is only for "nothing loaded at all".
    isError: (isError && data === undefined) || isRetrying,
    isLoading,
  })
    .with({ unsupportedFilter: true }, () => (
      <JournalMessage role="status">
        {taskFilter === 'pending'
          ? 'Open lines are in CoreLive for Mac. The journal has finished ones.'
          : 'This link asks for something the journal does not have.'}{' '}
        Clear filters to see your finished lines.
      </JournalMessage>
    ))
    .with({ invalidSearch: true }, () => (
      <JournalMessage id={SEARCH_ERROR_ID} role="status">
        Edit your search to use up to {COMPLETED_JOURNAL_SEARCH_MAX_LENGTH}{' '}
        characters of plain text, or clear filters.
      </JournalMessage>
    ))
    .with({ unavailableCategory: true }, () => (
      <JournalMessage role="status">
        {categoryId === null
          ? 'This link has no valid category. Choose one, or clear filters.'
          : 'This category does not exist any more. Choose another one, or clear filters.'}
      </JournalMessage>
    ))
    .with({ isError: true }, () => (
      <JournalFailure
        fetchStatus={fetchStatus}
        isRetriedAbove={isRetriedAbove}
        onRetry={(button) => void retryInitialPage(button)}
      />
    ))
    .with({ waitingForConnection: true }, () => (
      <JournalMessage role="status">
        The journal will load when you’re back online.
      </JournalMessage>
    ))
    .with({ isLoading: true }, () => (
      <div>
        <p role="status" className="sr-only">
          Loading finished lines…
        </p>
        {/* As many rows as the first screen has. */}
        <div aria-hidden="true" className="divide-y">
          {Array.from({ length: 8 }, (_, row) => (
            <div key={row} className="flex h-11 items-center gap-4">
              <Skeleton className="h-4 max-w-72 flex-1" />
              <Skeleton className="ml-auto h-4 w-24" />
            </div>
          ))}
        </div>
      </div>
    ))
    .with({ hasEntries: false }, () => (
      <JournalEmpty
        isFiltered={isFiltered}
        search={search}
        scope={describeScope(selectedCategory?.name, period, customDateRange)}
        isEmptyCategory={
          selectedCategory !== undefined &&
          period === 'all' &&
          searchParams.get('direct') === null
        }
        onSearchEverywhere={searchEverywhere}
        namedCategory={availableCategories.find(
          ({ id, name }) =>
            id !== categoryId && name.toLowerCase() === search.toLowerCase(),
        )}
        onShowCategory={(namedId) => {
          updateJournalUrl({
            search: '',
            direct: '',
            period: '',
            from: '',
            to: '',
            category: String(namedId),
          })
          journalRef.current?.focus({ preventScroll: true })
        }}
      />
    ))
    .otherwise(() => (
      <JournalDays
        key={viewKey}
        entries={allEntries}
        isFiltered={isFiltered}
        rowsAbove={rowsAbove}
        countByDay={countByDay}
        pagination={pagination}
      />
    ))

  return (
    <HomeSection
      ref={journalRef}
      id={JOURNAL_ELEMENT_ID}
      tabIndex={-1}
      className="scroll-mt-16 outline-none first:pt-8"
      aria-labelledby="journal-heading"
      aria-busy={fetchStatus === 'fetching'}
    >
      <HomeSectionHeader
        title={
          <JournalHeading
            // An old answer says nothing about a link that cannot be read.
            data={canLoadJournal ? data : undefined}
            isFiltered={isFiltered}
            narrowedCategoryName={
              period !== 'all' || search !== ''
                ? selectedCategory?.name
                : undefined
            }
            onShowWholeCategory={showWholeCategory}
          >
            {allEntries.length > 0 && canLoadJournal ? (
              <CopyLinesButton
                // "Copied." belongs to this view.
                key={viewKey}
                isInline
                tasks={async () => readWholeView(queryClient, scope)}
              />
            ) : null}
            {isFiltered || !canLoadJournal ? (
              <Button
                type="button"
                variant="link"
                className={INLINE_BUTTON_CLASS}
                onClick={clearFilters}
              >
                Clear filters
              </Button>
            ) : null}
          </JournalHeading>
        }
        description={
          <>
            {describeOrder(isFiltered || rowsAbove.size === 0)} To change or
            undo a line, open Details in <OpenCoreLive />.
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <JournalSearch
          ref={searchInputRef}
          value={draft}
          errorId={
            invalidSearch && !unsupportedFilter ? SEARCH_ERROR_ID : undefined
          }
          applied={search}
          isInvalid={invalidSearch}
          onChange={setDraft}
          onClear={() => applySearch('')}
          onSubmit={applySearch}
        />
        <CompletedTodosFilters
          categories={availableCategories}
          period={period}
          categoryId={categoryId}
          isCategoryGone={unavailableCategory}
          includeSubcategories={includeSubcategories}
          onIncludeSubcategoriesChange={(include) =>
            narrow({ direct: include ? '' : '1' })
          }
          customDateRange={customDateRange}
          firstDay={firstDay}
          onPeriodChange={(nextPeriod) =>
            narrow({
              period: nextPeriod === 'all' ? '' : nextPeriod,
              from: '',
              to: '',
            })
          }
          onCategoryChange={(nextCategoryId) =>
            // Another category starts with everything in it.
            narrow({ category: nextCategoryId?.toString() ?? '', direct: '' })
          }
          onCustomDateRangeChange={(range) => {
            if (!range.from || !range.to) return
            narrow({
              period: 'custom',
              from: format(range.from, 'yyyy-MM-dd'),
              to: format(range.to, 'yyyy-MM-dd'),
            })
          }}
        />
      </div>
      {journalContent}
    </HomeSection>
  )
}
