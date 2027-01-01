import type {
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { cn } from '@corelive/live-editor/cn'
import { toLocalDayKey } from '@corelive/live-editor/day'
import { formatCalendarDay } from '@corelive/live-editor/formatCalendarDay'
import { Button } from '@corelive/live-editor/ui/button'
import { AlertCircle, CalendarDays, Undo2, X } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react'

import type { CaretLine } from './caretLine'
import { lineClock } from './clock'
import type {
  DurableEditorSnapshot,
  DurableEditorStore,
  UndoneLine,
} from './editor/DurableEditorStore'
import { finishKeys } from './editor/isApplePlatform'
import { formatAcceleratorForDisplay } from './formatAcceleratorForDisplay'

export type ActionFeedback = {
  text: string
  /** Where it was asked for. The line below the note leaves out what a view over the note has shown. */
  origin: EditorView
  categoryId?: string
  expiresAt?: number
  /** Takes back what the message says, such as another category or several finished lines. */
  onUndo?: () => void
  /** Leads to files in Finder: those that did not open, or the one that was just written. */
  onShowFiles?: () => void
  /** Names the button of {@link onShowFiles}. */
  files?: 'old' | 'exported'
  /** Something the writer asked for did not happen, so the header asks for a look into Details. */
  isProblem?: true
}
/** What can be done after a result of Details or Your year. */
export type NextAfterResult = Pick<ActionFeedback, 'onShowFiles' | 'files'>
export type ActionOutcome = {
  /** Left out when the writer sees by itself that it worked. */
  success?: string
  failure?: string
  durationMs?: number
}
/** What LiveEditor shows below its header: the note, or a view over it. */
export type EditorView = 'note' | 'details' | 'year'
type FooterProps = {
  state: DurableEditorSnapshot
  retrying: boolean
  onRetry: () => Promise<void>
  main: Extract<OfflineEditorSnapshot, { phase: 'ready' }>
  store: DurableEditorStore
  view: EditorView
  /** Settings ▸ LiveEditor ▸ "Show save and sync status" puts {@link NativeFooter} away. */
  hasStatusLine: boolean
  /** The selected category is for notes, where no line is finished. */
  isNotesOnly: boolean
  /** The accelerator that brings LiveEditor back, or an empty string. */
  shortcut: string
  /** The line with the caret, which the save line speaks about. */
  caretLine: CaretLine
  field: RefObject<HTMLTextAreaElement | null>
  /** Finishes the line with the caret, like Command+Enter. */
  onFinishLine: () => void
  detailsButton: RefObject<HTMLButtonElement | null>
  onDetails: () => void
  yearButton: RefObject<HTMLButtonElement | null>
  onYear: () => void
  feedback: ActionFeedback | null
  onDismiss: () => void
  onSelect: (id: string) => Promise<void>
  onUndo: (line: Pick<UndoneLine, 'id'>) => Promise<void>
  run: (
    operation: () => Promise<unknown>,
    outcome?: ActionOutcome,
  ) => Promise<void>
}

/** How long the writing has to rest before the line below the note says "Saved" again. */
const SAVED_REST_MS = 700

/** Holds "Saving" over the short rests between words, so that the line below the note does not blink while somebody types.
 * @example const isSaving = useSavingUntilRest(state.save)
 */
function useSavingUntilRest(save: DurableEditorSnapshot['save']): boolean {
  const [isResting, setIsResting] = useState(true)
  if (save === 'saving' && isResting) setIsResting(false)
  useEffect(() => {
    if (save !== 'saved' || isResting) return
    const timer = setTimeout(() => setIsResting(true), SAVED_REST_MS)
    return (): void => clearTimeout(timer)
  }, [save, isResting])
  return save === 'saving' || (save === 'saved' && !isResting)
}

/** How long lines may be on their way before the line below the note counts them. */
const WAIT_COUNTS_AFTER_MS = 3_000

/** Tells whether lines have waited for a while although there is a connection.
 *
 * Most are sent within a second. A count that comes and goes that fast would only move the words below the note.
 * @example const isWaitLong = useLongWait(main.sync)
 */
function useLongWait({ state, waitingCount }: OfflineSyncStatus): boolean {
  const isOnItsWay =
    waitingCount > 0 && (state === 'syncing' || state === 'synced')
  const [isLong, setIsLong] = useState(false)
  if (!isOnItsWay && isLong) setIsLong(false)
  useEffect(() => {
    if (!isOnItsWay) return
    const timer = setTimeout(() => setIsLong(true), WAIT_COUNTS_AFTER_MS)
    return (): void => clearTimeout(timer)
  }, [isOnItsWay])
  return isLong
}

/**
 * The one line below the note: what happened to the writing, and at most one thing to do about it.
 *
 * Its height never changes, so background work cannot move the text above it. Unsaved writing comes
 * before every other message. {@link NativeEditor} leaves it out when the writer turned it off.
 * @example <NativeFooter {...props} />
 */
export function NativeFooter(props: FooterProps) {
  const isInNote = props.view === 'note' && !props.isNotesOnly
  const caretLine: CaretLine = isInNote ? props.caretLine : { kind: 'none' }
  const isSaving = useSavingUntilRest(props.state.save)
  const isWaitLong = useLongWait(props.main.sync)
  const statusProps = { ...props, caretLine, isSaving, isWaitLong }
  const { text, detail, isStrong, isFailure, isRoutine, actions, ...next } =
    describeStatus(statusProps)
  const isFirstFinish = next.isFirstFinish === true
  return (
    <footer className="flex h-10 shrink-0 items-center gap-2 border-t border-border pr-2 pl-6 type-small">
      {isFailure && (
        <AlertCircle
          className="size-4 shrink-0 text-destructive"
          aria-hidden="true"
        />
      )}
      {/* The buttons stand outside, so a screen reader reads the message and not its buttons. */}
      <div
        className="min-w-0 flex-1 leading-4 text-muted-foreground"
        aria-label="Writing status"
        role="status"
        // Saving is the usual thing. A screen reader that said so at each pause would talk into the writing.
        aria-live={isRoutine ? 'off' : 'polite'}
      >
        {/* A long file name is cut; the tooltip has it whole. */}
        <p
          className={cn(
            detail ? 'truncate' : 'line-clamp-2',
            isStrong && 'text-foreground',
            isFailure && 'font-medium text-foreground',
          )}
          title={text}
        >
          <FittingWords text={isFirstFinish ? NO_WORDS : text} />
          <FirstFinish isShown={isFirstFinish} onYear={props.onYear} />
        </p>
        <p className="truncate" title={detail} hidden={!detail}>
          <FittingWords text={detail || NO_WORDS} />
        </p>
      </div>
      {actions}
      <LineAction {...statusProps} isShown={next.hasLineAction === true} />
      <WindowKey
        shortcut={props.shortcut}
        isShown={next.hasWindowKey === true}
      />
    </footer>
  )
}

/** Shortens a status for a window under 400px, where the button beside it says the rest.
 * @example shortWords('2 changes wait to sync') // => '2 changes to sync'
 */
const shortWords = (text: string): string =>
  text
    .replace(/^(Saved|Saving) on this Mac(…?)$/, '$1$2')
    .replace(/^Your (?:writing|notes) stays? on this Mac$/, 'On this Mac')
    .replace(/ waits? to sync$/, ' to sync')
    .replace(/ this window back$/, ' it back')
    .replace(/ Sign in to sync\.$/, '')
    .replace(/ your finished lines$/, '')

/** Shows a status in words that fit, so that none is cut in the middle in a narrow window.
 *
 * Every text gets the same elements, so that the next status only changes the letters. Chromium ends a step of
 * Command+Z when an element leaves the page between two letters, and one letter would stay behind.
 * @example <FittingWords text="Saved on this Mac" /> // => "Saved" beside the button in a narrow window
 */
function FittingWords({ text }: { text: string }) {
  return (
    <span
      data-short={shortWords(text)}
      className="max-[400px]:after:content-[attr(data-short)]"
    >
      <span className="max-[400px]:hidden">{text}</span>
    </span>
  )
}

/** Somebody with more finished lines than this knows the key of the window. */
const HINTS_UNTIL = 6

/** What the line below the note needs besides the state of LiveEditor. */
type StatusProps = FooterProps & {
  /** From {@link useSavingUntilRest}. */
  isSaving: boolean
  /** From {@link useLongWait}. */
  isWaitLong: boolean
}

/** The message below the note, a quieter second line, and what stands at the right. */
interface Status {
  text: string
  detail?: string | undefined
  /** In ink: something good that is worth reading. */
  isStrong?: boolean
  isFailure?: true
  /** Only the state of saving and syncing, which changes all the time. */
  isRoutine?: true
  /** {@link FirstFinish} says {@link text}, with a link in it. */
  isFirstFinish?: boolean
  /** What can be done about a message. */
  actions?: ReactNode
  /** {@link LineAction} stands at the right. */
  hasLineAction?: boolean
  /** {@link WindowKey} stands at the right. */
  hasWindowKey?: boolean
}

/** Says when the line with the caret was finished, for as long as the caret is there.
 *
 * The first finished line leads on to Your year, and says how to get the window back before somebody closes it.
 * @returns The status, or null when the caret is in no finished line.
 * @example describeFinish(props) // => { text: 'Finished 17:05', isStrong: true, hasLineAction: true }
 */
function describeFinish(props: StatusProps): Status | null {
  const { main, caretLine, shortcut } = props
  if (caretLine.kind !== 'finished') return null
  const { completedAt } = caretLine
  // Main tells the day anew at midnight.
  const { day: today, timezone } = main.workspace.today
  const day = toLocalDayKey(new Date(completedAt), timezone)
  if (countFinished(main) <= 1 && day === today)
    return {
      text: 'Finished. It is in Your year, under today.',
      isFirstFinish: true,
      detail: shortcut
        ? `${formatAcceleratorForDisplay(shortcut, 'darwin')} brings this window back`
        : undefined,
      isStrong: true,
      hasLineAction: true,
    }
  return {
    text:
      day === today
        ? `Finished ${lineClock(timezone).format(completedAt)}`
        : `Finished on ${formatCalendarDay(day, 'longWithWeekday')}`,
    detail: syncCopy(main.sync, {
      isBusy: true,
      isWaitLong: props.isWaitLong,
    }),
    hasLineAction: true,
    // A caret that only goes through old lines is no news for a screen reader.
    ...(isLastFinish(props) ? { isStrong: true } : { isRoutine: true }),
  }
}

/** Tells whether nothing was typed since the line with the caret was finished, so that Command+Z opens it too.
 * @example isLastFinish(props) // => true
 */
const isLastFinish = ({ store, caretLine }: StatusProps): boolean =>
  caretLine.kind === 'finished' && store.lastFinish()?.id === caretLine.id

/** Picks what the line below the note says; the first case that applies wins.
 * @example describeStatus(props) // => { text: 'Saved on this Mac', isRoutine: true, hasLineAction: true }
 */
function describeStatus(props: StatusProps): Status {
  const { state, main, store, view } = props
  // A view over the note shows its results by itself, below its list.
  const feedback =
    view === 'note' && props.feedback?.origin === 'note' ? props.feedback : null
  if (state.save === 'failed' || props.retrying)
    return {
      text: props.retrying ? 'Saving on this Mac…' : 'Not saved on this Mac',
      ...(feedback ? { detail: feedback.text } : {}),
      isFailure: true,
      actions: view !== 'details' && <RecoveryActions {...props} />,
    }
  if (feedback)
    return {
      text: feedback.text,
      // An answer to what somebody just did, unlike the quiet words about saving.
      isStrong: true,
      actions: (
        <FeedbackActions
          {...props}
          feedback={feedback}
          canDismiss={feedback.expiresAt === undefined}
        />
      ),
    }
  if (view === 'note' && state.error)
    return {
      text: state.error,
      actions: <DismissButton onDismiss={() => store.dismissRefusal()} />,
    }
  const finish = describeFinish(props)
  if (finish) return finish
  const isAtOpenLine = props.caretLine.kind === 'open'
  const sync = syncCopy(main.sync, {
    isBusy: isAtOpenLine,
    isWaitLong: props.isWaitLong,
  })
  const routine = {
    text: saveCopy(state, main, props.isSaving),
    isRoutine: true,
    // A device that was never attached (or deliberately signed out) shows only the save line.
    // Details says it above its lists.
    detail: view === 'details' ? '' : sync,
  } as const
  // An open line comes first. The sign on Details still leads to the login.
  if (isAtOpenLine) return { ...routine, hasLineAction: true }
  if (main.sync.state === 'sign-in-to-sync')
    return {
      ...routine,
      actions: view !== 'details' && <SignInButton {...props} />,
    }
  return { ...routine, hasWindowKey: needsWindowKey(props) }
}

/** Counts the finished lines that this Mac knows about, to tell a new person from everybody else.
 * Lines from before are in the archive; without an account, all of them count as pending.
 * @example countFinished(main) // => 1
 */
export function countFinished({ workspace }: FooterProps['main']): number {
  const { eligibleUndoCount, pendingCount, today } = workspace
  return Math.max(eligibleUndoCount, pendingCount, today.total)
}

/** Tells whether somebody is new enough to be told how this window comes back. It has no icon of its own.
 * @example needsWindowKey(props) // => true in the empty note of the first start
 */
function needsWindowKey({ state, main, view, isNotesOnly }: FooterProps) {
  const finished = countFinished(main)
  return (
    view === 'note' &&
    !isNotesOnly &&
    // Someone with an account has used CoreLive before, and so has whoever finished more than a few lines.
    main.sync.boundEmail === null &&
    finished <= HINTS_UNTIL &&
    // Beside the first open line stands how to finish it. Before and after that, this.
    (finished > 0 || state.text === '')
  )
}

/** What stands in a part of the save line while it is hidden.
 *
 * When an element or a text leaves the page between two letters, Chromium ends a step of Command+Z there, and a letter
 * would stay behind. So the parts stay, each with one text that is never empty, and only their letters change. */
const NO_WORDS = ' '

/** Whether a part of the save line can be seen. It stays in the page also while it cannot; see {@link NO_WORDS}. */
interface Shown {
  isShown: boolean
}

/** Says where the first finished line is, and leads there.
 * @example <FirstFinish isShown onYear={openYear} />
 */
function FirstFinish({ isShown, onYear }: Shown & Pick<FooterProps, 'onYear'>) {
  const say = (words: string): string => (isShown ? words : NO_WORDS)
  return (
    <span hidden={!isShown}>
      <span className="max-[400px]:hidden">{say('Finished. ')}</span>
      <span>{say('It is in ')}</span>
      <button
        type="button"
        title="Your year"
        className="rounded underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onYear}
      >
        {say('Your year')}
      </button>
      <span>{say(', under today.')}</span>
    </span>
  )
}

/** Names the key that brings the window back, while somebody is new.
 * @example <WindowKey isShown shortcut="Alt+Space" />
 */
function WindowKey({ isShown, shortcut }: Shown & { shortcut: string }) {
  const hasWords = isShown && shortcut !== ''
  const say = (words: string): string => (hasWords ? words : NO_WORDS)
  return (
    <p
      hidden={!hasWords}
      className="shrink-0 pr-3 text-right leading-4 text-muted-foreground"
    >
      <kbd className="font-sans font-medium text-foreground">
        {say(formatAcceleratorForDisplay(shortcut, 'darwin'))}
      </kbd>
      <span>{say(' shows and hides ')}</span>
      <span className="max-[400px]:hidden">{say('this window')}</span>
      <span className="min-[401px]:hidden">{say('it')}</span>
    </p>
  )
}

/** Does what can be done with the line that has the caret: finish it, or open it again.
 *
 * It is one button, so its second meaning comes under the pointer of whoever has just pressed it. The second half of
 * a double-click does nothing.
 * @example <LineAction {...props} isShown />
 */
function LineAction(props: StatusProps & Shown) {
  const { isShown, state, main, caretLine, onFinishLine, onUndo } = props
  const isFinished = caretLine.kind === 'finished'
  const label = isFinished ? 'Undo' : 'Finish the line'
  const hasKey = isShown && (!isFinished || isLastFinish(props))
  return (
    <Button
      variant="ghost"
      size="sm"
      className="shrink-0 text-[13px]"
      hidden={!isShown}
      title={isFinished ? 'Open the line again' : undefined}
      disabled={state.exitPending || (isFinished && state.busy)}
      onClick={(event) => {
        if (event.detail > 1) return
        if (isFinished) void onUndo({ id: caretLine.id })
        else onFinishLine()
      }}
    >
      <Undo2 aria-hidden="true" className={isFinished ? undefined : 'hidden'} />
      <span>{isShown ? label : NO_WORDS}</span>
      <kbd
        hidden={!hasKey}
        className={cn(
          'font-sans font-normal text-muted-foreground',
          // Once the key was used, a narrow window needs the room for the words at the left.
          (isFinished || countFinished(main) > 0) && 'max-[400px]:hidden',
        )}
      >
        {hasKey ? (isFinished ? '⌘Z' : finishKeys()) : NO_WORDS}
      </kbd>
    </Button>
  )
}

/** Opens the login window, beside the words that say why.
 * {@link NativeFooter} and {@link NativeStatusActions} share it.
 * @example <SignInButton {...props} />
 */
function SignInButton({ run, store }: FooterProps) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="shrink-0 text-[13px]"
      onClick={() =>
        void run(async () => store.host.signIn(), {
          failure: 'Could not open sign in. Please try again.',
        })
      }
    >
      Sign in
    </Button>
  )
}

/** Says why someone should look into Details, or undefined when there is no reason.
 * {@link NativeHeaderActions} shows it as a sign on its button, with these words for the tooltip.
 * @example describeAttention(props) // => 'You are signed out.'
 */
function describeAttention({
  state,
  main,
  feedback,
}: FooterProps): string | undefined {
  const { blockedCount } = main.workspace
  if (state.save === 'failed') return 'Not saved on this Mac.'
  if (blockedCount > 0)
    return blockedCount === 1
      ? '1 line needs your decision.'
      : `${blockedCount} lines need your decision.`
  if (main.sync.state === 'sign-in-to-sync') return 'Your session ended.'
  return state.error || feedback?.isProblem
    ? 'Something needs attention.'
    : undefined
}

/** Provides the same way into Details and Your year in every save/sync state.
 * {@link PreparedEditor} keeps this mounted independently of footer visibility. Undo stands here
 * only while the line below the note, its usual place, is turned off.
 * @example <NativeHeaderActions {...props} />
 */
export function NativeHeaderActions(props: FooterProps) {
  const { state, view, detailsButton, onDetails, yearButton, onYear } = props
  const { caretLine } = props
  const failed = state.save === 'failed'
  const attention = describeAttention(props)
  const recovery = useRef<HTMLSpanElement>(null)
  const previousSave = useRef(state.save)
  useEffect(() => {
    // Announce one confirmed recovery, even when routine status announcements are hidden.
    if (recovery.current)
      recovery.current.textContent =
        previousSave.current === 'failed' && state.save === 'saved'
          ? 'Saved on this Mac'
          : ''
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- retain the prior external-store state for the live-region transition
    if (state.save !== 'saving') previousSave.current = state.save
  }, [state.save])
  return (
    <>
      {!props.hasStatusLine && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Undo"
          title="Open the line again"
          hidden={view !== 'note' || caretLine.kind !== 'finished'}
          disabled={state.busy}
          onClick={(event) => {
            // After the first press of a double-click, another line can be meant.
            if (event.detail > 1) return
            if (caretLine.kind === 'finished')
              void props.onUndo({ id: caretLine.id })
          }}
        >
          <Undo2 aria-hidden="true" />
        </Button>
      )}
      <Button
        ref={detailsButton}
        // The header is quiet before the first line, and a problem is not.
        className={cn(
          'px-2.5 aria-expanded:bg-accent',
          attention && 'text-foreground',
        )}
        variant="ghost"
        aria-expanded={view === 'details'}
        aria-controls="completion-details"
        aria-label={attention ? `${attention} Open details` : 'Details'}
        title={attention ?? 'Finished lines, Undo and export'}
        onClick={onDetails}
      >
        {attention && (
          <AlertCircle
            // A narrow window needs the room for the name of the category; the line below the note has the words.
            className={cn('max-[439px]:hidden', failed && 'text-destructive')}
            aria-hidden="true"
          />
        )}
        {failed || props.retrying
          ? state.busy || props.retrying
            ? 'Saving'
            : 'Not saved'
          : 'Details'}
      </Button>
      <Button
        ref={yearButton}
        className="px-2.5 aria-expanded:bg-accent"
        variant="ghost"
        aria-expanded={view === 'year'}
        aria-controls="your-year"
        aria-label="Your year"
        title="Your year"
        onClick={onYear}
      >
        {/* A narrow window has no room for both words. */}
        <CalendarDays className="min-[440px]:hidden" aria-hidden="true" />
        <span className="max-[439px]:hidden">Your year</span>
      </Button>
      <span ref={recovery} className="sr-only" role="status" />
      <span className="sr-only" role="alert">
        {failed
          ? 'Not saved on this Mac. Open Details to retry or copy your writing.'
          : (state.error ?? '')}
      </span>
      <span className="sr-only" role="status">
        {view === 'note' && props.feedback && !props.hasStatusLine
          ? 'Action result available in Details.'
          : ''}
      </span>
    </>
  )
}

/** Offers what can be done about unsaved writing or a missing sign-in at the top of {@link NativeDetails}.
 * It is empty while everything is in order, so the finished lines come first.
 * @example <NativeStatusActions {...props} />
 */
export function NativeStatusActions(props: FooterProps) {
  const { state, main, store, retrying, run } = props
  if (state.save === 'failed' || retrying)
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-2 font-medium">
          <AlertCircle
            className="size-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          {retrying ? 'Saving on this Mac…' : 'Not saved on this Mac'}
        </p>
        <div className="flex flex-wrap gap-2">
          <RecoveryActions {...props} />
          {state.unsavedCategoryCount > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="text-[13px]"
              onClick={() =>
                void run(async () => store.copyUnsavedWriting(), {
                  success: 'Unsaved categories copied with their names.',
                })
              }
            >
              Copy unsaved categories
            </Button>
          )}
        </div>
      </div>
    )
  if (main.sync.state === 'sign-in-to-sync')
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-48 flex-1">
          Your session ended. Your finished lines are safe on this Mac. Sign in
          again to see them on CoreLive Dashboard too.
        </p>
        <SignInButton {...props} />
      </div>
    )
  if (main.sync.state === 'waiting')
    return (
      <p className="text-muted-foreground">
        You are offline. You can write, finish lines and change categories.
        CoreLive Dashboard gets it all when there is a connection.
      </p>
    )
  return null
}

/** The two ways out of a failed save, beside the message that says so.
 * {@link NativeFooter} and {@link NativeStatusActions} share it.
 * @example <RecoveryActions {...props} />
 */
function RecoveryActions({
  state,
  store,
  run,
  retrying,
  onRetry,
}: FooterProps) {
  return (
    <div className="flex shrink-0 flex-wrap gap-2">
      <Button
        size="sm"
        variant="outline"
        className="text-[13px]"
        disabled={state.busy || retrying}
        onClick={() => void onRetry()}
      >
        Retry
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="text-[13px]"
        onClick={() =>
          void run(async () => store.copyWriting(), {
            success: 'Copied',
            failure:
              'Could not copy. Close Details, then select your writing and copy it.',
            durationMs: 2000,
          })
        }
      >
        Copy writing
      </Button>
    </div>
  )
}

/** Describes local persistence without implying that pending writing is durable.
 * A note with a file also says whether the file holds the newest text.
 * @param isSaving - From {@link useSavingUntilRest}.
 * @example saveCopy(state, main, false)
 */
function saveCopy(
  state: DurableEditorSnapshot,
  { workspace, sync }: FooterProps['main'],
  isSaving: boolean,
): string {
  if (state.save === 'failed') return 'Not saved on this Mac'
  if (isSaving) return 'Saving on this Mac…'
  const file = workspace.categories.find(
    (category) => category.id === workspace.selectedCategoryId,
  )?.file
  // Nothing was written yet, so nothing is saved; a new person can know where it will be.
  // With an account, the finished lines go to CoreLive Dashboard, and only the notes stay.
  if (!file && state.text === '')
    return sync.boundEmail === null
      ? 'Your writing stays on this Mac'
      : 'Your notes stay on this Mac'
  if (!file) return 'Saved on this Mac'
  const name = file.path.split('/').at(-1)
  return workspace.draft.revision === file.savedRevision
    ? `Saved on this Mac and in ${name}`
    : `Saved on this Mac. ⌘S writes ${name}`
}

/** Says what CoreLive Dashboard does not have yet, apart from the safety of the writing on this Mac.
 *
 * It is silent while nothing waits. Main looks at the Dashboard about once a minute, so words for "synced" and
 * "syncing" would take turns below the note without any news in them.
 * @param sync - Attachment and sync state published by main.
 * @param words.isBusy - "Finish the line" stands at the right, so the sentence cannot ask for the login there.
 * @param words.isWaitLong - From {@link useLongWait}.
 * @returns The sync line copy, or '' when nothing should be shown.
 * @example syncCopy({ state: 'synced', waitingCount: 0, lastSyncedAt: null, boundEmail: null }, { isBusy: false, isWaitLong: false }) // => ''
 */
function syncCopy(
  sync: OfflineSyncStatus,
  words: { isBusy: boolean; isWaitLong: boolean },
): string {
  const { isBusy, isWaitLong } = words
  const count = sync.waitingCount
  const pending =
    count === 0
      ? ''
      : `${count} ${count === 1 ? 'change waits' : 'changes wait'} to sync`
  return {
    'local-only': '',
    waiting: pending && `Offline. ${pending}`,
    syncing: isWaitLong ? pending : '',
    'sign-in-to-sync': sync.boundEmail
      ? isBusy
        ? 'Your session ended.'
        : 'Your session ended. Sign in to sync.'
      : 'Sign in to sync your finished lines',
    synced: isWaitLong ? pending : '',
  }[sync.state]
}

/** Announces an actual action result, with its Undo or the way to its file.
 * {@link NativeDetails} and {@link YourYear} show it below their lists, together with the reason for a failure.
 * Two lines of text in all leave room for the lists in the lowest window; the tooltips have the rest.
 * @example <ActionMessage error={null} feedback={feedback} onDismiss={dismiss} onSelect={select} />
 */
export function ActionMessage({
  error,
  feedback,
  onDismiss,
  onSelect,
}: {
  error: string | null
} & Pick<FooterProps, 'feedback' | 'onDismiss' | 'onSelect'>) {
  const lines = error && feedback ? 'truncate' : 'line-clamp-2'
  return (
    <div className="flex min-h-10 items-center gap-2 pr-2 pl-6">
      {/* The space above and below stands here: on the text it would show the top of a third line. */}
      <div className="min-w-0 flex-1 py-1 text-[13px]">
        {error && (
          <p className={lines} title={error}>
            {error}
          </p>
        )}
        {feedback && (
          <p role="status" className={lines} title={feedback.text}>
            {feedback.text}
          </p>
        )}
      </div>
      {feedback && (
        <FeedbackActions
          feedback={feedback}
          onDismiss={onDismiss}
          onSelect={onSelect}
        />
      )}
    </div>
  )
}

/** Leads to the category that got its text back, or puts the message away.
 * @example <FeedbackActions feedback={feedback} onDismiss={dismiss} onSelect={select} />
 */
function FeedbackActions({
  feedback,
  canDismiss = true,
  onDismiss,
  onSelect,
}: {
  feedback: ActionFeedback
  /** False for a message that goes away by itself a moment later. */
  canDismiss?: boolean
} & Pick<FooterProps, 'onDismiss' | 'onSelect'>) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      {feedback.categoryId !== undefined && (
        <Button
          variant="ghost"
          size="sm"
          className="text-[13px]"
          onClick={() => void onSelect(feedback.categoryId!)}
        >
          Open note
        </Button>
      )}
      {feedback.onShowFiles && (
        <Button
          variant="ghost"
          size="sm"
          className="text-[13px]"
          onClick={feedback.onShowFiles}
        >
          {feedback.files === 'exported' ? 'Show in Finder' : 'Show old files'}
        </Button>
      )}
      {feedback.onUndo && (
        <Button
          variant="ghost"
          size="sm"
          className="text-[13px]"
          onClick={feedback.onUndo}
        >
          <Undo2 aria-hidden="true" />
          Undo
        </Button>
      )}
      {canDismiss && <DismissButton onDismiss={onDismiss} />}
    </div>
  )
}

/** Puts a message away that has no time limit.
 * @param label - For a screen reader, when another message can stand near it.
 * @example <DismissButton onDismiss={dismiss} />
 */
export function DismissButton({
  label = 'Dismiss message',
  onDismiss,
  ...props
}: ComponentProps<'button'> & {
  label?: string
  onDismiss: () => void
}) {
  return (
    <Button
      {...props}
      variant="ghost"
      size="icon"
      className="size-8 shrink-0"
      aria-label={label}
      title="Dismiss"
      onClick={onDismiss}
    >
      <X aria-hidden="true" />
    </Button>
  )
}
