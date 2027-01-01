import {
  HISTORY_LIMIT,
  type OfflineDetailsPage,
  type OfflineRecoveryPage,
  type OfflineUndoPage,
} from '@corelive/desktop-contract/offline-editor-api'
import type {
  LocalCategory,
  OfflineCompletion,
  OfflineEditorSnapshot,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { cn } from '@corelive/live-editor/cn'
import { toLocalDayKey } from '@corelive/live-editor/day'
import { formatCalendarDay } from '@corelive/live-editor/formatCalendarDay'
import { shiftIsoDate } from '@corelive/live-editor/shiftIsoDate'
import { Button } from '@corelive/live-editor/ui/button'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { lineClock } from './clock'
import type {
  DurableEditorStore,
  UndoneLine,
} from './editor/DurableEditorStore'
import { finishKeys } from './editor/isApplePlatform'
import { FinishedLineRow } from './FinishedLineRow'
import {
  ActionMessage,
  type ActionFeedback,
  type NextAfterResult,
} from './NativeFooter'
import {
  completionTime,
  nameCategory,
  RepairDialog,
  type RecoveryCopy,
  type Repair,
} from './RepairDialog'
import { SearchLines } from './SearchLines'
import { useSingleClick } from './useSingleClick'
import { useLocalDay } from './year/useLocalDay'

type ReadySnapshot = Extract<OfflineEditorSnapshot, { phase: 'ready' }>
type Pages = {
  details: OfflineDetailsPage
  undo: OfflineUndoPage
  recovery: OfflineRecoveryPage
}
/** How many lines a list shows at first, and how many come with each step. */
const FIRST_COUNT = 50
/** A search field stands above more lines than fit into a window. */
const SEARCH_FROM = 20
/** The headings of the lists. */
const LIST_HEADING_CLASS =
  'w-fit rounded text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring'
const failureCopy = {
  'category-removed': 'Its category was deleted. Choose where to keep it.',
  'invalid-time':
    'CoreLive Dashboard did not accept its time. Check the date and time.',
  conflict:
    'It was changed here and on CoreLive Dashboard. Choose the version to keep.',
  dependency: 'An earlier change has to arrive first. Retry the sync.',
} as const

/** How many rows each list of Details shows. */
type Counts = Record<keyof Pages, number>

/** Reads the first rows of a list in steps that main allows, so that also its oldest row can be reached.
 * @param count - How many rows; main answers at most {@link HISTORY_LIMIT} at once.
 * @returns The answers, the newest rows first.
 * @example const pages = await readSteps(1050, async (offset, limit) => host.details(generation, offset, limit))
 */
async function readSteps<Page>(
  count: number,
  read: (offset: number, limit: number) => Promise<Page>,
): Promise<[Page, ...Page[]]> {
  const rest: Promise<Page>[] = []
  for (let offset = HISTORY_LIMIT; offset < count; offset += HISTORY_LIMIT)
    rest.push(read(offset, Math.min(HISTORY_LIMIT, count - offset)))
  return Promise.all([read(0, Math.min(HISTORY_LIMIT, count)), ...rest])
}

/** Loads the first rows of each list, keeping the previous ones visible during a refresh and rejecting obsolete replies.
 * No renderer network access or workspace-wide history copy is needed to open Details. Each read starts at the
 * newest row, so a line that goes away or comes cannot hide another one.
 * @param search - Leaves only the finished lines that contain it.
 * @example useDetailPages(store, main, counts, 'invoice')
 */
function useDetailPages(
  store: DurableEditorStore,
  main: ReadySnapshot,
  counts: Counts,
  search: string,
) {
  const { details: detailCount, undo: undoCount, recovery: copyCount } = counts
  const [state, setState] = useState<{
    pages: Pages | null
    /** What the finished lines of {@link pages} were searched for. */
    search: string
    key: string
    error: boolean
  }>({ pages: null, search: '', key: '', error: false })
  const [retryVersion, setRetryVersion] = useState(0)
  const requestKey = [
    main.generation,
    main.workspace.revision,
    main.workspace.eligibleUndoCount,
    detailCount,
    undoCount,
    copyCount,
    retryVersion,
    search,
  ].join(':')
  useEffect(() => {
    let stale = false
    void Promise.all([
      readSteps(detailCount, async (offset, limit) =>
        store.host.details(main.generation, offset, limit),
      ),
      readSteps(undoCount, async (offset, limit) =>
        store.host.undoHistory(main.generation, offset, limit, search),
      ),
      readSteps(copyCount, async (offset, limit) =>
        store.host.recoveryCopies(main.generation, offset, limit),
      ),
    ])
      .then(([details, undo, recovery]) => {
        if (stale) return
        const pages = {
          details: {
            ...details[0],
            records: details.flatMap(({ records }) => records),
          },
          undo: {
            ...undo[0],
            completions: undo.flatMap(({ completions }) => completions),
            waitingIds: undo.flatMap(({ waitingIds }) => waitingIds),
          },
          recovery: {
            ...recovery[0],
            copies: recovery.flatMap(({ copies }) => copies),
          },
        }
        setState({ pages, search, key: requestKey, error: false })
      })
      .catch(() => {
        if (!stale)
          setState((previous) => ({
            ...previous,
            key: requestKey,
            error: true,
          }))
      })
    return (): void => {
      stale = true
    }
  }, [
    store,
    main.generation,
    main.workspace.revision,
    main.workspace.eligibleUndoCount,
    detailCount,
    undoCount,
    copyCount,
    retryVersion,
    search,
    requestKey,
  ])
  return {
    ...state,
    loading: state.key !== requestKey,
    retry: (): void => setRetryVersion((value) => value + 1),
  }
}

/** Brings the next rows of a list when its end comes near the window, and with a press for whoever uses the keyboard.
 * {@link NativeDetails} puts it below a list that has more rows than it shows.
 * @param onMore - Asks for the next rows. It is called again only after the list has grown.
 * @example <MoreRows shown={50} isLoading={false} hasFailed={false} onMore={() => grow('undo')} />
 */
function MoreRows({
  shown,
  isLoading,
  hasFailed,
  onMore,
}: {
  shown: number
  isLoading: boolean
  /** The last rows could not be read, so the next try is a press. */
  hasFailed: boolean
  onMore: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const onNear = useEffectEvent(() => {
    if (!isLoading && !hasFailed) onMore()
  })
  useEffect(() => {
    const end = button.current
    if (!end || typeof IntersectionObserver === 'undefined') return
    // The rows are there before somebody who scrolls has reached them.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) onNear()
      },
      { root: end.closest('#completion-details'), rootMargin: '0px 0px 600px' },
    )
    observer.observe(end)
    return (): void => observer.disconnect()
    // While something loads, a new end can come near without being asked for. The end of loading looks again.
  }, [shown, isLoading])
  return (
    <Button
      ref={button}
      variant="ghost"
      size="sm"
      className="-ml-2.5"
      disabled={isLoading}
      onClick={(event) => {
        // This button goes off or away. From the last row, the Tab key leads to the new ones.
        const rows = event.currentTarget
          .closest('section')
          ?.querySelectorAll('li')
        if (rows) [...rows].at(-1)?.focus({ preventScroll: true })
        onMore()
      }}
    >
      {isLoading ? 'Loading…' : 'Show more'}
    </Button>
  )
}

/** Shows what needs a decision first, then every finished line with Undo, and writing that was set aside.
 * Repairs open a focus-trapped dialog above this panel; Escape closes only the topmost surface.
 * @example <NativeDetails store={store} main={main} busy={busy} onClose={close} onUndo={undo} onSelect={select} onFeedback={announce} error={error} feedback={feedback} onDismiss={dismiss} />
 */
export function NativeDetails({
  store,
  main,
  busy,
  onClose,
  onUndo,
  onSelect,
  onFeedback,
  onWrite,
  searchRequest = 0,
  actions,
  error,
  feedback,
  onDismiss,
}: {
  store: DurableEditorStore
  main: ReadySnapshot
  busy: boolean
  actions?: ReactNode
  /** Why the last action failed. Like {@link feedback} it stands below the lists, so scrolling never hides it. */
  error: string | null
  /** The result of the last action. */
  feedback: ActionFeedback | null
  onDismiss: () => void
  onClose: () => void
  onUndo: (completion: UndoneLine) => Promise<void>
  onSelect: (categoryId: string) => Promise<void>
  onFeedback: (text: string, next?: NextAfterResult) => void
  /** Leads to a note where a line can be written and finished. */
  onWrite: () => void
  /** Changes with each press of Command+F, and is 0 without one. */
  searchRequest?: number
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const messageSlot = useRef<HTMLDivElement>(null)
  /** A result that was there before Details opened has had its turn. */
  const seenFeedback = useRef(feedback)
  const pane = useRef<HTMLDivElement>(null)
  /** Where the keyboard was last in Details, to return there after a command. */
  const lastFocused = useRef<HTMLElement | null>(null)
  /** Where the focus was put back after a command; its result can arrive a moment later. */
  const returnedTo = useRef<HTMLElement | null>(null)
  const repairOpener = useRef<HTMLElement | null>(null)
  const [counts, setCounts] = useState<Counts>({
    details: FIRST_COUNT,
    undo: FIRST_COUNT,
    recovery: FIRST_COUNT,
  })
  const [repair, setRepair] = useState<Repair | null>(null)
  const id = repair ? JSON.stringify(repair) : undefined
  const [search, setSearch] = useState('')
  const data = useDetailPages(store, main, counts, search)
  const searchLines = useCallback(
    (text: string): void => {
      // The field also tells its text a moment after it appeared, when the list can be longer already.
      if (text === search) return
      setSearch(text)
      setCounts((current) => ({ ...current, undo: FIRST_COUNT }))
    },
    [search],
  )
  const categories = main.workspace.categories
  const openRepair = (next: Repair): void => {
    // These dialogs open without a Radix Trigger, so retain their actual opener.
    repairOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    // A new action begins, so the result of the last one is no longer the newest.
    onDismiss()
    setRepair(next)
  }
  useEffect(() => {
    heading.current?.focus()
  }, [])
  useEffect(() => {
    // A running command keeps its buttons off, so the focus is settled when it is done. An open dialog
    // keeps the focus and shows its own error.
    const isSettled = !busy && repair === null
    const undoneBy =
      feedback === seenFeedback.current ? undefined : feedback?.undoneBy
    seenFeedback.current = isSettled ? feedback : seenFeedback.current
    const focused = document.activeElement
    // A pressed button that is off or gone drops the focus on the page, where Escape does nothing.
    const isFocusLost = focused === document.body
    // The Undo button goes away with its row. Someone who went on to another control keeps their
    // place, and so does the Undo button in the header.
    const isAtUndo =
      focused === returnedTo.current ||
      (focused === undoneBy && pane.current?.contains(focused) === true)
    const showsMessage = isFocusLost
      ? undoneBy !== undefined || error !== null
      : undoneBy !== undefined && isAtUndo
    const lastControl = lastFocused.current
    returnedTo.current =
      isSettled && isFocusLost && !showsMessage
        ? lastControl?.isConnected && !lastControl.matches(':disabled')
          ? lastControl
          : heading.current
        : null
    const target = showsMessage ? messageSlot.current : returnedTo.current
    const settledTarget = isSettled ? target : null
    settledTarget?.focus({ preventScroll: true })
  }, [feedback, error, repair, busy])
  /** The next rows of one list, or nothing when it shows all. */
  const moreOf = (kind: keyof Pages): ReactNode => {
    const total = data.pages?.[kind].total ?? 0
    const shown = counts[kind]
    if (total <= shown) return null
    return (
      <MoreRows
        shown={shown}
        isLoading={data.loading}
        hasFailed={data.error}
        onMore={() =>
          setCounts((current) => ({
            ...current,
            [kind]: current[kind] + FIRST_COUNT,
          }))
        }
      />
    )
  }

  // The page can be newer than the snapshot that counts.
  const blockedCount = Math.max(
    main.workspace.blockedCount,
    data.pages?.details.records.filter(({ entry }) => entry.state === 'blocked')
      .length ?? 0,
  )
  // Without an account nothing ever leaves this Mac, so nothing waits either.
  const hasAccount =
    main.sync.state !== 'local-only' || main.sync.boundEmail !== null
  return (
    <div
      ref={pane}
      onFocus={(event) => {
        lastFocused.current = event.target
      }}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !repair) {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <section
        id="completion-details"
        aria-labelledby="completion-details-title"
        className="min-h-12 min-w-0 flex-1 space-y-6 overflow-y-auto px-6 py-4 text-sm"
      >
        <div className="flex items-start justify-between gap-2">
          {/* The title stands as high as that of Your year. */}
          <div className="space-y-0.5 pt-1">
            <h2
              id="completion-details-title"
              ref={heading}
              tabIndex={-1}
              className="w-fit rounded text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Details
            </h2>
            <p className="type-small text-muted-foreground">
              Every line you finished, from all categories.
            </p>
          </div>
          <div className="-mr-2.5 flex">
            {/* It stands above the list, whose end can be years away. */}
            <ExportWriting
              generation={main.generation}
              store={store}
              busy={busy}
              onFeedback={onFeedback}
            />
          </div>
        </div>
        {actions}
        {data.error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <p>Could not load details. Your writing is still available.</p>
            <Button size="sm" variant="outline" onClick={data.retry}>
              Retry
            </Button>
          </div>
        )}
        {data.loading && !data.pages && (
          <p role="status" className="text-muted-foreground">
            Loading…
          </p>
        )}
        <RemovedCategories
          categories={categories}
          busy={busy}
          onRepair={openRepair}
        />
        {/* A line that needs a decision comes before the lines that are fine. */}
        {blockedCount > 0 && data.pages && (
          <DecisionLines
            page={data.pages.details}
            blockedCount={blockedCount}
            categories={categories}
            busy={busy}
            loading={data.loading}
            onRepair={openRepair}
            store={store}
            more={moreOf('details')}
          />
        )}
        {data.pages && data.pages.recovery.total > 0 && (
          <RecoveryCopies
            page={data.pages.recovery}
            main={main}
            store={store}
            busy={busy || data.loading}
            onRestore={(copy) => openRepair({ kind: 'recovery', copy })}
            onSelect={onSelect}
            onFeedback={onFeedback}
            more={moreOf('recovery')}
          />
        )}
        {data.pages && (
          <FinishedLines
            page={data.pages.undo}
            categories={categories}
            busy={busy || data.loading}
            onUndo={onUndo}
            onMove={(completion) => openRepair({ kind: 'move', completion })}
            onWrite={onWrite}
            search={data.search}
            isSearching={search !== '' || data.search !== ''}
            searchRequest={searchRequest}
            onType={onDismiss}
            onSearch={searchLines}
            hasAccount={hasAccount}
            isAlone={blockedCount === 0 && data.pages.recovery.total === 0}
            more={moreOf('undo')}
          />
        )}
        {repair && (
          <RepairDialog
            key={id}
            repair={repair}
            main={main}
            store={store}
            onClose={(saved) => {
              // Saved repairs can remove their action on the next page refresh.
              if (saved) repairOpener.current = null
              setRepair(null)
            }}
            restoreFocus={() => {
              const opener = repairOpener.current
              if (opener?.isConnected && !opener.matches(':disabled'))
                opener.focus()
              // The title stands at the top: focusing it would lose the place in the list.
              else (messageSlot.current ?? heading.current)?.focus()
            }}
            onFeedback={onFeedback}
          />
        )}
      </section>
      {(error || feedback) && (
        <div
          ref={messageSlot}
          tabIndex={-1}
          className="shrink-0 border-t border-border outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ActionMessage
            error={error}
            feedback={feedback}
            onDismiss={onDismiss}
            onSelect={onSelect}
          />
        </div>
      )}
    </div>
  )
}

/** What every list of {@link NativeDetails} gets: the way to its next rows, or null when it shows all. */
type More = { more: ReactNode }

/**
 * The lines that can still be taken back, newest first, under a heading for each day.
 *
 * {@link NativeDetails} shows it in every state. The heading of a day stays in sight while its lines go by.
 * @param hasAccount - Rows say when CoreLive Dashboard does not have their line yet. Opened lines have no row here.
 * @example <FinishedLines page={page} categories={categories} busy={false} onUndo={undo} onMove={move} hasAccount={false} isAlone more={null} />
 */
function FinishedLines({
  page,
  categories,
  busy,
  onUndo,
  onMove,
  onWrite,
  search,
  isSearching,
  searchRequest,
  onType,
  onSearch,
  hasAccount,
  isAlone,
  more,
}: {
  page: OfflineUndoPage
  categories: LocalCategory[]
  busy: boolean
  onUndo: (completion: UndoneLine) => Promise<void>
  onMove: (completion: OfflineCompletion) => void
  onWrite: () => void
  /** What the page was read for; empty for all lines. */
  search: string
  /** Keeps the field, and the focus in it, until all lines are back. */
  isSearching: boolean
  searchRequest: number
  onType: () => void
  onSearch: (text: string) => void
  hasAccount: boolean
  /** No other list stands above this one. */
  isAlone: boolean
} & More) {
  const { today, timezone } = useLocalDay()
  const onlyFirstClick = useSingleClick()
  const clock = lineClock(timezone)
  const waitingIds = new Set(hasAccount ? page.waitingIds : [])
  const openedCount = hasAccount ? page.openedCount : 0
  const days = new Map<string, OfflineCompletion[]>()
  for (const completion of page.completions) {
    const day = toLocalDayKey(new Date(completion.completedAt), timezone)
    const lines = days.get(day)
    if (lines) lines.push(completion)
    else days.set(day, [completion])
  }
  return (
    <section
      aria-labelledby="finished-lines-title"
      className="space-y-3"
      // The next line comes under the pointer when one goes away.
      onClickCapture={onlyFirstClick}
    >
      <h3
        id="finished-lines-title"
        tabIndex={-1}
        // Alone under "Details", the days say enough, and the first line stands higher.
        className={cn(LIST_HEADING_CLASS, isAlone && 'sr-only')}
      >
        Finished lines
      </h3>
      {(isSearching || searchRequest > 0 || page.total > SEARCH_FROM) && (
        <SearchLines
          request={searchRequest}
          onType={onType}
          onSearch={onSearch}
        />
      )}
      {search !== '' ? (
        <p role="status" className="text-[13px] text-muted-foreground">
          {page.total === 0
            ? `No finished line has “${search}” in it.`
            : page.total === 1
              ? `1 finished line has “${search}” in it.`
              : `${page.total} finished lines have “${search}” in them.`}
        </p>
      ) : page.total === 0 ? (
        <>
          <p>Write a line and press {finishKeys()}. It shows up here.</p>
          <Button size="sm" onClick={onWrite}>
            Write a line
          </Button>
        </>
      ) : null}
      {openedCount > 0 && (
        <p className="type-small text-muted-foreground">
          {openedCount === 1
            ? '1 line that you opened again is still on CoreLive Dashboard. The next sync takes it out.'
            : `${openedCount} lines that you opened again are still on CoreLive Dashboard. The next sync takes them out.`}
        </p>
      )}
      {[...days].map(([day, completions]) => (
        <div key={day}>
          <h4
            // The list has 16px above it, and the browser would stop this below them.
            className="type-small sticky -top-4 z-10 -mx-6 bg-background px-6 py-1 font-medium text-muted-foreground"
          >
            {day === today
              ? 'Today'
              : day === shiftIsoDate(today, -1)
                ? 'Yesterday'
                : formatCalendarDay(day, 'longWithWeekday')}
          </h4>
          <ul>
            {completions.map((completion) => (
              <FinishedLineRow
                key={completion.id}
                line={completion}
                clock={clock}
                categories={categories}
                busy={busy}
                note={waitingIds.has(completion.id) ? 'Waits to sync' : null}
                onUndo={onUndo}
                onMove={onMove}
              />
            ))}
          </ul>
        </div>
      ))}
      {more}
    </section>
  )
}

/**
 * The lines that CoreLive Dashboard refused, with what can be done about each.
 *
 * {@link NativeDetails} shows it only while there is one. Lines that only wait say so in the list of finished lines.
 * @example <DecisionLines page={page} blockedCount={1} categories={categories} busy={false} loading={false} onRepair={repair} store={store} more={null} />
 */
function DecisionLines({
  page,
  blockedCount,
  categories,
  busy,
  loading,
  onRepair,
  store,
  more,
}: {
  page: OfflineDetailsPage
  blockedCount: number
  categories: LocalCategory[]
  busy: boolean
  loading: boolean
  onRepair: (repair: Repair) => void
  store: DurableEditorStore
} & More) {
  return (
    <section
      aria-labelledby="decision-lines-title"
      aria-busy={loading}
      className="space-y-3"
    >
      <h3
        id="decision-lines-title"
        tabIndex={-1}
        className={LIST_HEADING_CLASS}
      >
        {blockedCount === 1
          ? '1 line needs your decision'
          : `${blockedCount} lines need your decision`}
      </h3>
      <ul>
        {page.records
          .filter(({ entry }) => entry.state === 'blocked')
          .map(({ entry, completion }) => (
            <li
              key={completion.id}
              tabIndex={-1}
              className="space-y-1 border-t border-border py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <p className="wrap-anywhere whitespace-pre-wrap leading-5">
                {completion.title}
              </p>
              <p className="wrap-anywhere text-[13px] text-muted-foreground">
                {nameCategory(categories, completion.categoryId)} ·{' '}
                {completionTime(completion.completedAt, completion.timezone)}
              </p>
              {completion.originalCategoryId !== completion.categoryId && (
                <p className="text-[13px] text-muted-foreground">
                  Originally in{' '}
                  {nameCategory(categories, completion.originalCategoryId)}
                </p>
              )}
              {completion.originalCompletedAt !== completion.completedAt && (
                <p className="text-[13px] text-muted-foreground">
                  Original time:{' '}
                  {completionTime(
                    completion.originalCompletedAt,
                    completion.timezone,
                  )}
                </p>
              )}
              <p className="text-[13px]">
                {entry.failure
                  ? failureCopy[entry.failure]
                  : 'Needs your decision'}
              </p>
              <PendingActions
                entry={entry}
                completion={completion}
                categories={categories}
                busy={busy}
                loading={loading}
                onRepair={onRepair}
                store={store}
              />
            </li>
          ))}
      </ul>
      {more}
    </section>
  )
}

/**
 * Writing that CoreLive set aside when two versions met, so that none of it is lost.
 *
 * Settings ▸ Sync details leads here with "Open recovery copies". {@link NativeDetails} leaves it out
 * while there is no copy.
 * @example <RecoveryCopies page={page} main={main} store={store} busy={false} onRestore={restore} onSelect={select} onFeedback={announce} more={null} />
 */
function RecoveryCopies({
  page,
  main,
  store,
  busy,
  onRestore,
  onSelect,
  onFeedback,
  more,
}: {
  page: OfflineRecoveryPage
  main: ReadySnapshot
  store: DurableEditorStore
  busy: boolean
  onRestore: (copy: RecoveryCopy) => void
  onSelect: (categoryId: string) => Promise<void>
  onFeedback: (text: string) => void
} & More) {
  const { timezone } = useLocalDay()
  const copyText = async (text: string): Promise<void> => {
    const copied = await store.host
      .copyWriting(main.generation, text)
      .catch(() => false)
    onFeedback(
      copied
        ? 'Recovery copy copied.'
        : 'Could not copy writing. Please try again.',
    )
  }
  return (
    <section aria-labelledby="recovery-copies-title" className="space-y-3">
      <h3
        id="recovery-copies-title"
        tabIndex={-1}
        className={LIST_HEADING_CLASS}
      >
        Recovery copies
      </h3>
      <p className="text-[13px] text-muted-foreground">
        CoreLive kept this writing when two versions met.
      </p>
      <ul>
        {page.copies.map((copy) => (
          <li
            key={copy.id}
            tabIndex={-1}
            className="space-y-2 border-t border-border py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <p className="wrap-anywhere text-[13px] text-muted-foreground">
              {nameCategory(main.workspace.categories, copy.categoryId)} ·{' '}
              {completionTime(copy.createdAt, timezone)}
            </p>
            <pre className="wrap-anywhere max-h-40 overflow-auto whitespace-pre-wrap font-sans leading-5">
              {copy.text}
            </pre>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copyText(copy.text)}
              >
                Copy this text
              </Button>
              {copy.restoredTo === undefined ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => onRestore(copy)}
                >
                  Restore writing
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void onSelect(copy.restoredTo!)}
                >
                  View restored writing
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {more}
    </section>
  )
}

/** Writes all writing of this Mac into one file that the writer chooses.
 * It saves first, so that the newest letters are in the file.
 * @example <ExportWriting generation={1} store={store} busy={false} onFeedback={announce} />
 */
function ExportWriting({
  generation,
  store,
  busy,
  onFeedback,
}: {
  generation: number
  store: DurableEditorStore
  busy: boolean
  onFeedback: (text: string, next?: NextAfterResult) => void
}) {
  const exportWriting = async (): Promise<void> => {
    try {
      if (!(await store.flush()))
        return onFeedback(
          'Save failed. Copy your live writing before exporting saved files.',
        )
      if (await store.host.export(generation))
        onFeedback('Writing exported.', {
          onShowFiles: () => void store.host.showFiles('export'),
          files: 'exported',
        })
      else onFeedback('Export was not completed.')
    } catch {
      onFeedback('Could not export writing. Please try again.')
    }
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      className="font-normal text-muted-foreground"
      title="All notes and finished lines of this Mac in one file"
      disabled={busy}
      onClick={() => void exportWriting()}
    >
      Export writing
    </Button>
  )
}

/** Offers the repair matching a definite server rejection; uncertain deliveries remain immutable.
 * @example <PendingActions {...props} />
 */
function PendingActions({
  entry,
  completion,
  categories,
  busy,
  loading,
  onRepair,
  store,
}: {
  entry: OfflineDetailsPage['records'][number]['entry']
  completion: OfflineCompletion
  categories: LocalCategory[]
  busy: boolean
  loading: boolean
  onRepair: (repair: Repair) => void
  store: DurableEditorStore
}) {
  if (entry.state !== 'blocked') return null
  const disabled = busy || loading
  return (
    <div className="flex flex-wrap gap-1">
      {entry.failure === 'category-removed' && (
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => {
            const source = categories.find(
              (category) => category.id === completion.categoryId,
            )
            // A category that is still in use keeps its other writing: only this task moves.
            if (source)
              onRepair(
                source.removed
                  ? { kind: 'category', source }
                  : { kind: 'move', completion, isRefused: true },
              )
          }}
        >
          Choose category
        </Button>
      )}
      {entry.failure === 'invalid-time' && (
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onRepair({ kind: 'time', completion })}
        >
          Correct time
        </Button>
      )}
      {entry.failure === 'conflict' && completion.remote && (
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onRepair({ kind: 'conflict', completion })}
        >
          Compare versions
        </Button>
      )}
      {entry.failure === 'dependency' && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void store.command({
              type: 'retrySync',
              commandId: crypto.randomUUID(),
              completionId: completion.id,
            })
          }
        >
          Retry sync
        </Button>
      )}
    </div>
  )
}

/** Keeps removed-category writing visible and offers an explicit destination choice.
 * @example <RemovedCategories categories={categories} busy={busy} onRepair={setRepair} />
 */
function RemovedCategories({
  categories,
  busy,
  onRepair,
}: {
  categories: LocalCategory[]
  busy: boolean
  onRepair: (repair: Repair) => void
}) {
  if (!categories.some((category) => category.removed)) return null
  return (
    <section aria-label="Deleted categories with writing" className="space-y-3">
      <h3 className={LIST_HEADING_CLASS}>Deleted categories with writing</h3>
      {categories
        .filter((category) => category.removed)
        .map((category) => (
          <div
            key={category.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2"
          >
            <p className="wrap-anywhere min-w-0">
              {nameCategory(categories, category.id)}
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => onRepair({ kind: 'category', source: category })}
            >
              Move writing
            </Button>
          </div>
        ))}
    </section>
  )
}
