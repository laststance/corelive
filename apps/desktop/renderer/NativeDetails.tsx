import type {
  OfflineDetailsPage,
  OfflineRecoveryPage,
  OfflineUndoPage,
} from '@corelive/desktop-contract/offline-editor-api'
import type {
  LocalCategory,
  OfflineCompletion,
  OfflineEditorSnapshot,
  OfflineWorkspace,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import {
  createCategoryHierarchy,
  getCategoryPath,
} from '@corelive/live-editor/categoryHierarchy'
import { toLocalDayKey } from '@corelive/live-editor/day'
import { formatCalendarDay } from '@corelive/live-editor/formatCalendarDay'
import { shiftIsoDate } from '@corelive/live-editor/shiftIsoDate'
import { Button } from '@corelive/live-editor/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@corelive/live-editor/ui/dialog'
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { lineClock } from './clock'
import type { DurableEditorStore } from './editor/DurableEditorStore'
import { finishKeys } from './editor/isApplePlatform'
import { ActionMessage, type ActionFeedback } from './NativeFooter'
import { useLocalDay } from './year/useLocalDay'

type ReadySnapshot = Extract<OfflineEditorSnapshot, { phase: 'ready' }>
type RecoveryCopy = OfflineWorkspace['recoveryCopies'][number]
type Repair =
  | { kind: 'category'; source: LocalCategory }
  | { kind: 'time' | 'conflict'; completion: OfflineCompletion }
  | {
      kind: 'move'
      completion: OfflineCompletion
      /** The dashboard refused the category it had, so the one it is in now can be chosen too. */
      isRefused?: true
    }
  | { kind: 'recovery'; copy: RecoveryCopy }
type Pages = {
  details: OfflineDetailsPage
  undo: OfflineUndoPage
  recovery: OfflineRecoveryPage
}
const PAGE_SIZE = 20
/** A list's heading takes the focus after Next and Previous; see {@link NativeDetails}. */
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

/** Writes a moment as "December 31, 2026, 21:33".
 * @param timezone - The zone that was recorded with the line. It is named when this Mac has another one.
 * @example completionTime(Date.UTC(2026, 11, 31, 12, 33), 'Asia/Tokyo') // => 'December 31, 2026, 21:33'
 */
function completionTime(timestamp: number, timezone?: string): string {
  const { timeZone: here } = Intl.DateTimeFormat().resolvedOptions()
  const zone = timezone ?? here
  try {
    const day = formatCalendarDay(toLocalDayKey(new Date(timestamp), zone))
    const time = `${day}, ${lineClock(zone).format(timestamp)}`
    return zone === here ? time : `${time} (${zone})`
  } catch {
    return new Date(timestamp).toISOString()
  }
}

/** Names a category with its parent, so two that are called the same can be told apart.
 * @example nameCategory(categories, id) // => 'Reading / Books'
 */
function nameCategory(categories: LocalCategory[], id: string): string {
  const category = categories.find((entry) => entry.id === id)
  return category
    ? getCategoryPath(category, categories)
    : `Removed category ${id}`
}

/** The first row that each list of Details shows. */
type Offsets = Record<keyof Pages, number>

/** Finds the last pages that have rows, for lists that became shorter.
 * @returns The offsets to show instead, or null when every page is inside its list.
 * @example lastPages({ details: 0, undo: 20, recovery: 0 }, pages) // => undo is 0 when 20 rows are left
 */
function lastPages(offsets: Offsets, pages: Pages): Offsets | null {
  const lastOf = (kind: keyof Pages): number =>
    Math.min(
      offsets[kind],
      Math.floor(Math.max(0, pages[kind].total - 1) / PAGE_SIZE) * PAGE_SIZE,
    )
  const last: Offsets = {
    details: lastOf('details'),
    undo: lastOf('undo'),
    recovery: lastOf('recovery'),
  }
  const isInside = (Object.keys(last) as (keyof Pages)[]).every(
    (kind) => last[kind] === offsets[kind],
  )
  return isInside ? null : last
}

/** Loads bounded local pages, keeping the previous rows visible during a refresh and rejecting obsolete replies.
 * No renderer network access or workspace-wide history copy is needed to open Details.
 * @param onPastEnd - Gets the last pages that have rows when a list became shorter than its page.
 * @example useDetailPages(store, main, offsets, setOffsets)
 */
function useDetailPages(
  store: DurableEditorStore,
  main: ReadySnapshot,
  offsets: Offsets,
  onPastEnd: (offsets: Offsets) => void,
) {
  const { details: detailsAt, undo: undoAt, recovery: recoveryAt } = offsets
  const [state, setState] = useState<{
    pages: Pages | null
    key: string
    error: boolean
  }>({ pages: null, key: '', error: false })
  const [retryVersion, setRetryVersion] = useState(0)
  const requestKey = [
    main.generation,
    main.workspace.revision,
    main.workspace.eligibleUndoCount,
    detailsAt,
    undoAt,
    recoveryAt,
    retryVersion,
  ].join(':')
  useEffect(() => {
    let stale = false
    void Promise.all([
      store.host.details(main.generation, detailsAt, PAGE_SIZE),
      store.host.undoHistory(main.generation, undoAt, PAGE_SIZE),
      store.host.recoveryCopies(main.generation, recoveryAt, PAGE_SIZE),
    ])
      .then(([details, undo, recovery]) => {
        if (stale) return
        const pages = { details, undo, recovery }
        const last = lastPages(
          { details: detailsAt, undo: undoAt, recovery: recoveryAt },
          pages,
        )
        // The only row of the last page went away, so the page before it is the last one now.
        if (last) onPastEnd(last)
        else setState({ pages, key: requestKey, error: false })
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
    detailsAt,
    undoAt,
    recoveryAt,
    retryVersion,
    requestKey,
    onPastEnd,
  ])
  return {
    ...state,
    loading: state.key !== requestKey,
    retry: (): void => setRetryVersion((value) => value + 1),
  }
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
  onUndo: (completion: OfflineCompletion) => Promise<void>
  onSelect: (categoryId: string) => Promise<void>
  onFeedback: (text: string) => void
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
  const [offsets, setOffsets] = useState<Offsets>({
    details: 0,
    undo: 0,
    recovery: 0,
  })
  const [repair, setRepair] = useState<Repair | null>(null)
  const id = repair ? JSON.stringify(repair) : undefined
  const data = useDetailPages(store, main, offsets, setOffsets)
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
  /** Shows the page that a press of Next or Previous loads.
   * The button can be off on that page, so the focus goes to its list; there Escape still closes Details.
   * @example turnTo(event.currentTarget, 'undo', 20)
   */
  const turnTo = (
    button: HTMLElement,
    kind: keyof typeof offsets,
    offset: number,
  ): void => {
    const listHeading = button.closest('section')?.querySelector('h3')
    listHeading?.focus({ preventScroll: true })
    listHeading?.scrollIntoView({ block: 'start' })
    setOffsets((current) => ({ ...current, [kind]: offset }))
  }
  const paginate = (kind: keyof typeof offsets, total: number) =>
    total > PAGE_SIZE || offsets[kind] > 0 ? (
      <nav
        aria-label={`${kind} pages`}
        className="flex flex-wrap items-center gap-2"
      >
        <Button
          size="sm"
          variant="outline"
          disabled={offsets[kind] === 0 || data.loading}
          onClick={(event) =>
            turnTo(
              event.currentTarget,
              kind,
              Math.max(0, offsets[kind] - PAGE_SIZE),
            )
          }
        >
          Previous
        </Button>
        <span className="text-xs text-muted-foreground">
          {total === 0 ? '0' : Math.min(offsets[kind] + 1, total)}–
          {Math.min(offsets[kind] + PAGE_SIZE, total)} of {total}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={offsets[kind] + PAGE_SIZE >= total || data.loading}
          onClick={(event) =>
            turnTo(event.currentTarget, kind, offsets[kind] + PAGE_SIZE)
          }
        >
          Next
        </Button>
      </nav>
    ) : null

  // The page can be newer than the snapshot that counts.
  const blockedCount = Math.max(
    main.workspace.blockedCount,
    data.pages?.details.records.filter(({ entry }) => entry.state === 'blocked')
      .length ?? 0,
  )
  // Without an account nothing ever leaves this Mac, so nothing waits either.
  const hasAccount =
    main.sync.state !== 'local-only' || main.sync.boundEmail !== null
  const waitingLines = data.pages && (
    <WaitingLines
      page={data.pages.details}
      blockedCount={blockedCount}
      categories={categories}
      busy={busy}
      loading={data.loading}
      onRepair={openRepair}
      store={store}
      pagination={paginate('details', data.pages.details.total)}
    />
  )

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
        className="min-h-12 min-w-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 text-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <h2
            id="completion-details-title"
            ref={heading}
            tabIndex={-1}
            className="rounded text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Details
          </h2>
          <Button
            className="-mr-2.5"
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            Back to note
          </Button>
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
        {blockedCount > 0 && waitingLines}
        {data.pages && (
          <FinishedLines
            page={data.pages.undo}
            categories={categories}
            busy={busy || data.loading}
            onUndo={onUndo}
            onMove={(completion) => openRepair({ kind: 'move', completion })}
            pagination={paginate('undo', data.pages.undo.total)}
          />
        )}
        {blockedCount === 0 &&
          hasAccount &&
          data.pages !== null &&
          data.pages.details.total > 0 &&
          waitingLines}
        {data.pages && data.pages.recovery.total > 0 && (
          <RecoveryCopies
            page={data.pages.recovery}
            main={main}
            store={store}
            busy={busy || data.loading}
            onRestore={(copy) => openRepair({ kind: 'recovery', copy })}
            onSelect={onSelect}
            onFeedback={onFeedback}
            pagination={paginate('recovery', data.pages.recovery.total)}
          />
        )}
        <ExportWriting
          generation={main.generation}
          store={store}
          busy={busy}
          onFeedback={onFeedback}
        />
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

/** What every list of {@link NativeDetails} gets: Next and Previous, or null when one page holds all. */
type Pagination = { pagination: ReactNode }

/**
 * The lines that can still be taken back, newest first, under a heading for each day.
 *
 * {@link NativeDetails} shows it in every state. A page can begin in the middle of a day; the
 * heading then stands there again, because the page before it is not visible.
 * @example <FinishedLines page={page} categories={categories} busy={false} onUndo={undo} onMove={move} pagination={null} />
 */
function FinishedLines({
  page,
  categories,
  busy,
  onUndo,
  onMove,
  pagination,
}: {
  page: OfflineUndoPage
  categories: LocalCategory[]
  busy: boolean
  onUndo: (completion: OfflineCompletion) => Promise<void>
  onMove: (completion: OfflineCompletion) => void
} & Pagination) {
  const { today, timezone } = useLocalDay()
  const clock = lineClock(timezone)
  const days = new Map<string, OfflineCompletion[]>()
  for (const completion of page.completions) {
    const day = toLocalDayKey(new Date(completion.completedAt), timezone)
    days.set(day, [...(days.get(day) ?? []), completion])
  }
  return (
    <section aria-labelledby="finished-lines-title" className="space-y-3">
      <h3
        id="finished-lines-title"
        tabIndex={-1}
        className={LIST_HEADING_CLASS}
      >
        Finished lines
      </h3>
      {page.total === 0 ? (
        <p className="text-muted-foreground">
          Lines you finish show up here. Write a line and press {finishKeys()}.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Undo puts a line back in your note. There is no time limit.
        </p>
      )}
      {[...days].map(([day, completions]) => (
        <div key={day}>
          <h4 className="py-1 text-xs font-medium text-muted-foreground">
            {day === today
              ? 'Today'
              : day === shiftIsoDate(today, -1)
                ? 'Yesterday'
                : formatCalendarDay(day, 'longWithWeekday')}
          </h4>
          <ul>
            {completions.map((completion) => (
              <li
                key={completion.id}
                className="border-t border-border pb-1 pt-2.5"
              >
                <p
                  id={`line-${completion.id}`}
                  className="wrap-anywhere whitespace-pre-wrap leading-5"
                >
                  {completion.title}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <p className="wrap-anywhere text-xs text-muted-foreground">
                    <time
                      dateTime={new Date(completion.completedAt).toISOString()}
                      className="font-mono tabular-nums"
                    >
                      {clock.format(completion.completedAt)}
                    </time>{' '}
                    · {nameCategory(categories, completion.categoryId)}
                  </p>
                  <div className="-mr-2.5 ml-auto flex">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs"
                      aria-describedby={`line-${completion.id}`}
                      disabled={busy}
                      onClick={() => void onUndo(completion)}
                    >
                      Undo
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs"
                      aria-describedby={`line-${completion.id}`}
                      disabled={busy}
                      onClick={() => onMove(completion)}
                    >
                      Change category
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {pagination}
    </section>
  )
}

/**
 * The lines that CoreLive Dashboard does not have yet, those that need a decision first.
 *
 * {@link NativeDetails} shows it only on a Mac that was connected to an account, or when a line
 * was refused. Someone without an account has nothing to send.
 * @example <WaitingLines page={page} blockedCount={1} categories={categories} busy={false} loading={false} onRepair={repair} store={store} pagination={null} />
 */
function WaitingLines({
  page,
  blockedCount,
  categories,
  busy,
  loading,
  onRepair,
  store,
  pagination,
}: {
  page: OfflineDetailsPage
  blockedCount: number
  categories: LocalCategory[]
  busy: boolean
  loading: boolean
  onRepair: (repair: Repair) => void
  store: DurableEditorStore
} & Pagination) {
  const hasDecision = blockedCount > 0
  return (
    <section aria-labelledby="waiting-lines-title" aria-busy={loading}>
      {/* The lines that only wait stand in the list of finished lines already. */}
      <details open={hasDecision} className="group/waiting space-y-3">
        <summary className="-mx-2 flex cursor-pointer list-none items-center gap-1.5 rounded px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <h3
            id="waiting-lines-title"
            tabIndex={-1}
            className={LIST_HEADING_CLASS}
          >
            {hasDecision
              ? blockedCount === 1
                ? '1 line needs your decision'
                : `${blockedCount} lines need your decision`
              : `${page.total} not on CoreLive Dashboard yet`}
          </h3>
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform group-open/waiting:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <ul>
          {page.records.map(({ entry, completion }) => (
            <li
              key={completion.id}
              className="space-y-1 border-t border-border py-2.5"
            >
              <p className="wrap-anywhere whitespace-pre-wrap leading-5">
                {completion.title}
              </p>
              <p className="wrap-anywhere text-xs text-muted-foreground">
                {nameCategory(categories, completion.categoryId)} ·{' '}
                {completionTime(completion.completedAt, completion.timezone)}
              </p>
              {completion.originalCategoryId !== completion.categoryId && (
                <p className="text-xs text-muted-foreground">
                  Originally in{' '}
                  {nameCategory(categories, completion.originalCategoryId)}
                </p>
              )}
              {completion.originalCompletedAt !== completion.completedAt && (
                <p className="text-xs text-muted-foreground">
                  Original time:{' '}
                  {completionTime(
                    completion.originalCompletedAt,
                    completion.timezone,
                  )}
                </p>
              )}
              <p className="text-xs">
                {entry.state === 'blocked'
                  ? entry.failure
                    ? failureCopy[entry.failure]
                    : 'Needs your decision'
                  : completion.cancelled
                    ? 'Undo waits to sync'
                    : 'Waits to sync'}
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
        {pagination}
      </details>
    </section>
  )
}

/**
 * Writing that CoreLive set aside when two versions met, so that none of it is lost.
 *
 * Settings ▸ Sync details leads here with "Open recovery copies". {@link NativeDetails} leaves it out
 * while there is no copy.
 * @example <RecoveryCopies page={page} main={main} store={store} busy={false} onRestore={restore} onSelect={select} onFeedback={announce} pagination={null} />
 */
function RecoveryCopies({
  page,
  main,
  store,
  busy,
  onRestore,
  onSelect,
  onFeedback,
  pagination,
}: {
  page: OfflineRecoveryPage
  main: ReadySnapshot
  store: DurableEditorStore
  busy: boolean
  onRestore: (copy: RecoveryCopy) => void
  onSelect: (categoryId: string) => Promise<void>
  onFeedback: (text: string) => void
} & Pagination) {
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
      <p className="text-xs text-muted-foreground">
        CoreLive kept this writing when two versions met.
      </p>
      <ul>
        {page.copies.map((copy) => (
          <li key={copy.id} className="space-y-2 border-t border-border py-2.5">
            <p className="wrap-anywhere text-xs text-muted-foreground">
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
      {pagination}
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
  onFeedback: (text: string) => void
}) {
  const exportWriting = async (): Promise<void> => {
    try {
      if (!(await store.flush()))
        return onFeedback(
          'Save failed. Copy your live writing before exporting saved files.',
        )
      onFeedback(
        (await store.host.export(generation))
          ? 'Writing exported.'
          : 'Export was not completed.',
      )
    } catch {
      onFeedback('Could not export writing. Please try again.')
    }
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border pt-4">
      <p className="min-w-40 flex-1 text-xs text-muted-foreground">
        All notes and finished lines of this Mac in one file.
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => void exportWriting()}
      >
        Export writing
      </Button>
    </section>
  )
}

/** Confirms category, time or version changes before invoking one durable command; alternate writing remains preserved.
 * @example <RepairDialog repair={repair} main={main} store={store} onClose={close} onFeedback={announce} />
 */
function RepairDialog({
  repair,
  main,
  store,
  onClose,
  restoreFocus,
  onFeedback,
}: {
  repair: Repair
  main: ReadySnapshot
  store: DurableEditorStore
  onClose: (saved: boolean) => void
  restoreFocus: () => void
  onFeedback: (text: string) => void
}) {
  /** The category this repair moves something out of, which is no destination either. */
  const sourceId =
    repair.kind === 'category'
      ? repair.source.id
      : repair.kind === 'move' && !repair.isRefused
        ? repair.completion.categoryId
        : null
  // Migration placeholders are hidden from the editor, so they are never a destination.
  const destinations = createCategoryHierarchy(
    main.workspace.categories.filter(
      (category) => !category.removed && !category.historical,
    ),
  ).ordered.filter((category) => category.id !== sourceId)
  const suggestion =
    repair.kind === 'category'
      ? main.workspace.categoryMoves[repair.source.id]
      : repair.kind === 'recovery'
        ? repair.copy.categoryId
        : repair.kind === 'move'
          ? repair.completion.categoryId
          : undefined
  const [destination, setDestination] = useState(
    destinations.find((category) => category.id === suggestion)?.id ??
      destinations[0]?.id ??
      '',
  )
  // A category that was chosen can be deleted meanwhile. Only the writer chooses another one.
  const shownDestination =
    destinations.find((category) => category.id === destination)?.id ?? ''
  const [time, setTime] = useState(() => {
    if (repair.kind !== 'time') return ''
    const date = new Date(Math.min(repair.completion.completedAt, Date.now()))
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16)
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  /** Whether the writing itself is not saved; a plain refusal puts nothing at risk. */
  const [isUnsaved, setIsUnsaved] = useState(false)
  const submit = async (choice?: 'server' | 'local'): Promise<void> => {
    if (pending) return
    const command = repairCommand(repair, shownDestination, time, choice)
    if (!command) {
      setError('Choose a valid date and time that is not in the future.')
      return
    }
    setPending(true)
    setError('')
    setIsUnsaved(false)
    try {
      if (await store.command(command)) {
        onFeedback(
          main.sync.state === 'local-only'
            ? 'Change saved on this Mac.'
            : 'Change saved on this Mac. CoreLive Dashboard gets it with the next sync.',
        )
        onClose(true)
      } else {
        const { error: reason, save } = store.getSnapshot()
        setIsUnsaved(reason === null || save === 'failed')
        setError(
          reason ?? 'Could not save this change. Retry or copy your writing.',
        )
      }
    } catch {
      setIsUnsaved(true)
      setError('Could not save this change. Retry or copy your writing.')
    } finally {
      setPending(false)
    }
  }
  /** Closes the dialog without a change; the refusal it showed does not belong to the editor. */
  const cancel = (): void => {
    store.dismissRefusal()
    onClose(false)
  }
  const title =
    repair.kind === 'move' && repair.isRefused
      ? 'Choose category'
      : repairTitles[repair.kind]
  const categoryName = (id: string): string =>
    nameCategory(main.workspace.categories, id)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) cancel()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-1rem)] gap-3 overflow-y-auto p-4"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          restoreFocus()
        }}
        onEscapeKeyDown={(event) => {
          event.stopPropagation()
          if (pending) event.preventDefault()
        }}
        onPointerDownOutside={(event) => {
          if (pending) event.preventDefault()
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <RepairDescription repair={repair} categoryName={categoryName} />
        <RepairFields
          repair={repair}
          destinations={destinations}
          destination={shownDestination}
          setDestination={setDestination}
          time={time}
          setTime={setTime}
          pending={pending}
          categoryName={categoryName}
        />
        {error && (
          <div role="alert" className="space-y-1">
            <p className="text-sm">{error}</p>
            {isUnsaved && (
              <Button
                className="offline-action"
                variant="outline"
                onClick={() =>
                  void store
                    .copyWriting()
                    .then((copied) =>
                      setError(
                        copied
                          ? 'Writing copied. You can retry this change or cancel.'
                          : 'Could not copy writing. Please try again.',
                      ),
                    )
                }
              >
                Copy writing
              </Button>
            )}
          </div>
        )}
        <RepairActions
          repair={repair}
          pending={pending}
          destination={shownDestination}
          submit={submit}
          onClose={cancel}
        />
      </DialogContent>
    </Dialog>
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

/** Converts confirmed inputs into a typed command, rejecting invalid times before IPC.
 * @example const command = repairCommand(repair, destination, time, choice)
 */
function repairCommand(
  repair: Repair,
  destination: string,
  time: string,
  choice?: 'server' | 'local',
): WorkspaceCommand | null {
  const commandId = crypto.randomUUID()
  if (repair.kind === 'category')
    return {
      type: 'moveCategory',
      commandId,
      sourceId: repair.source.id,
      destinationId: destination,
    }
  else if (repair.kind === 'recovery')
    return {
      type: 'restoreRecovery',
      commandId,
      copyId: repair.copy.id,
      destinationId: destination,
    }
  else if (repair.kind === 'move')
    return {
      type: 'moveCompletion',
      commandId,
      completionId: repair.completion.id,
      categoryId: destination,
    }
  else if (repair.kind === 'conflict')
    return {
      type: 'resolveConflict',
      commandId,
      completionId: repair.completion.id,
      choice: choice ?? 'server',
      expectedLocalRevision: repair.completion.revision,
      expectedRemoteRevision: repair.completion.remote?.revision ?? 0,
      expectedRemoteCategoryId: repair.completion.remote?.categoryId,
    }
  else {
    const completedAt = new Date(time).getTime()
    if (
      !Number.isFinite(completedAt) ||
      completedAt < 0 ||
      completedAt > Date.now()
    ) {
      return null
    }
    return {
      type: 'correctTime',
      commandId,
      completionId: repair.completion.id,
      completedAt,
    }
  }
}

/** Shows destination inputs, original timestamps or the two compared versions for one repair.
 * @example <RepairFields {...props} />
 */
function RepairFields({
  repair,
  destinations,
  destination,
  setDestination,
  time,
  setTime,
  pending,
  categoryName,
}: {
  repair: Repair
  destinations: LocalCategory[]
  destination: string
  setDestination: (value: string) => void
  time: string
  setTime: (value: string) => void
  pending: boolean
  categoryName: (id: string) => string
}) {
  return (
    <>
      {' '}
      {(repair.kind === 'category' ||
        repair.kind === 'recovery' ||
        repair.kind === 'move') && (
        <label className="block text-sm">
          {/* Room for the list's focus ring, which stands 4 px outside. */}
          <span className="mb-1.5 block">Destination category</span>
          {destinations.length > 0 && (
            <select
              className="offline-field"
              value={destination}
              disabled={pending}
              onChange={(event) => setDestination(event.target.value)}
            >
              {destination === '' && destinations.length > 0 && (
                <option value="">Choose a category</option>
              )}
              {destinations.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryName(category.id)}
                </option>
              ))}
            </select>
          )}
          {!destinations.length && (
            <span className="text-muted-foreground">
              There is no other category yet. Make one with the menu at the top
              left, or in Settings ▸ Categories.
            </span>
          )}
        </label>
      )}
      {repair.kind === 'time' && (
        <div className="space-y-3 text-sm">
          <p>
            Original:{' '}
            {completionTime(
              repair.completion.originalCompletedAt,
              repair.completion.timezone,
            )}
          </p>
          <p>Recorded time zone: {repair.completion.timezone}</p>
          <label className="block space-y-1">
            Corrected time ({Intl.DateTimeFormat().resolvedOptions().timeZone}
            )
            <input
              type="datetime-local"
              className="offline-field"
              value={time}
              disabled={pending}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
        </div>
      )}
      {repair.kind === 'conflict' && (
        <div className="space-y-3 text-sm">
          <section className="space-y-1 border-t border-border pt-2">
            <h3 className="font-medium">On this Mac</h3>
            <p className="whitespace-pre-wrap break-words">
              {repair.completion.title}
            </p>
            <p>
              {categoryName(repair.completion.categoryId)} ·{' '}
              {completionTime(
                repair.completion.completedAt,
                repair.completion.timezone,
              )}
            </p>
          </section>
          <section className="space-y-1 border-t border-border pt-2">
            <h3 className="font-medium">On CoreLive Dashboard</h3>
            <p className="whitespace-pre-wrap break-words">
              {repair.completion.remote?.title}
            </p>
            {repair.completion.remote && (
              <p>
                {categoryName(repair.completion.remote.categoryId)} ·{' '}
                {completionTime(repair.completion.remote.completedAt)}
                {repair.completion.remote.cancelled ? ' · Cancelled' : ''}
              </p>
            )}
          </section>
        </div>
      )}
    </>
  )
}

/** Presents deliberate confirmation choices and blocks duplicate clicks during a durable commit.
 * @example <RepairActions {...props} />
 */
function RepairActions({
  repair,
  pending,
  destination,
  submit,
  onClose,
}: {
  repair: Repair
  pending: boolean
  destination: string
  submit: (choice?: 'server' | 'local') => Promise<void>
  onClose: () => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {repair.kind === 'conflict' ? (
        <>
          <Button
            className="offline-action"
            disabled={pending}
            onClick={() => void submit('server')}
          >
            Keep the Dashboard version
          </Button>
          <Button
            className="offline-action"
            variant="outline"
            disabled={pending}
            onClick={() => void submit('local')}
          >
            {repair.completion.remote?.cancelled
              ? 'Restore writing'
              : 'Keep the version on this Mac'}
          </Button>
        </>
      ) : (
        <Button
          className="offline-action"
          disabled={
            pending ||
            ((repair.kind === 'category' ||
              repair.kind === 'recovery' ||
              repair.kind === 'move') &&
              !destination)
          }
          onClick={() => void submit()}
        >
          {pending
            ? 'Saving…'
            : repair.kind === 'move' && !repair.isRefused
              ? 'Move'
              : 'Confirm'}
        </Button>
      )}
      <Button
        className="offline-action"
        variant="outline"
        disabled={pending}
        onClick={onClose}
      >
        Cancel
      </Button>
    </div>
  )
}

/** Explains preservation and the consequence of the currently confirmed repair.
 * @example <RepairDescription repair={repair} categoryName={categoryName} />
 */
function RepairDescription({
  repair,
  categoryName,
}: {
  repair: Repair
  categoryName: (id: string) => string
}) {
  return (
    // A web address has no space to break at.
    <DialogDescription className="wrap-anywhere min-w-0">
      {repair.kind === 'category'
        ? `Move writing from ${categoryName(repair.source.id)}. Existing writing in the destination will be kept.`
        : repair.kind === 'time'
          ? 'Review the original time before confirming a correction. The original timestamp stays in the record.'
          : repair.kind === 'recovery'
            ? 'Append this copy to a saved category. Existing writing will be kept.'
            : repair.kind === 'move'
              ? `${repair.isRefused ? 'Choose the category for' : 'Move'} “${repair.completion.title}”${repair.isRefused ? '' : ' to another category'}. Its time and your notes stay as they are.`
              : 'Choose the version to keep. The other text stays in Recovery copies.'}
    </DialogDescription>
  )
}
const repairTitles = {
  category: 'Move writing',
  time: 'Correct time',
  move: 'Change category',
  recovery: 'Restore writing',
  conflict: 'Compare versions',
} as const
