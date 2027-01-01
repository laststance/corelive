import type {
  OfflineCompletion,
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { cn } from '@corelive/live-editor/cn'
import { subscribeToCaret } from '@corelive/live-editor/finished-line-checks'
import { Button } from '@corelive/live-editor/ui/button'
import { AlertCircle, CalendarDays, Undo2, X } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  useSyncExternalStore,
} from 'react'

import type {
  DurableEditorSnapshot,
  DurableEditorStore,
  UndoneLine,
} from './editor/DurableEditorStore'
import { canFinishAt } from './editor/editorInput'
import { finishKeys } from './editor/isApplePlatform'
import { formatAcceleratorForDisplay } from './formatAcceleratorForDisplay'
import { useSingleClick } from './useSingleClick'

export type ActionFeedback = {
  text: string
  /** Where it was asked for. The line below the note leaves out what a view over the note has shown. */
  origin: EditorView
  categoryId?: string
  expiresAt?: number
  /** The pressed Undo button. It goes away with its row, so {@link NativeDetails} moves the focus to the message. */
  undoneBy?: Element | null
  /** Takes back what the message says. */
  onUndo?: () => void
  /** What it takes back, where "Undo" already means to open a finished line. */
  undoes?: 'move'
  /** Leads to files in Finder: those that did not open, or the one that was just written. */
  onShowFiles?: () => void
  /** Names the button of {@link onShowFiles}. */
  files?: 'old' | 'exported'
  /** Takes an Undo back, so that a line of an earlier day does not lose its time. */
  onFinishAgain?: () => void
  /** Something the writer asked for did not happen, so the header asks for a look into Details. */
  isProblem?: true
}
/** What can be done after a result of Details or Your year. */
export type NextAfterResult = Pick<
  ActionFeedback,
  'onUndo' | 'undoes' | 'onShowFiles' | 'files'
>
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
  /** The note, to know which line has the caret. */
  field: RefObject<HTMLTextAreaElement | null>
  /** Your year was opened since the window opened, so nothing has to lead there. */
  hasSeenYear: boolean
  /** Finishes the line with the caret, like Command+Enter. */
  onFinishLine: () => void
  /** Opens the finished line with the caret, like a press on its check mark. */
  onOpenLine: () => void
  detailsButton: RefObject<HTMLButtonElement | null>
  onDetails: () => void
  yearButton: RefObject<HTMLButtonElement | null>
  onYear: () => void
  feedback: ActionFeedback | null
  onDismiss: () => void
  onSelect: (id: string) => Promise<void>
  onUndo: (completion: UndoneLine) => Promise<void>
  run: (
    operation: () => Promise<unknown>,
    outcome?: ActionOutcome,
  ) => Promise<void>
}

/** Finds the line that was finished a moment ago, while Undo for it is still offered beside the note.
 * @example const completion = justFinished(state, main)
 */
function justFinished({
  state,
  main,
}: Pick<FooterProps, 'state' | 'main'>): OfflineCompletion | undefined {
  return state.notice
    ? main.workspace.recentUndo.find((entry) => entry.id === state.notice?.id)
    : undefined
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

/** Keeps what a button depends on while letters arrive, so that the button goes away only at the next rest.
 *
 * Chromium ends a step of Command+Z when an element leaves the page between two letters. The first letter of a word
 * would then stay behind when somebody takes the word back.
 * @param isSaving - From {@link useSavingUntilRest}.
 * @example const canOpen = useHeldWhileSaving(isAtFinishedLine, isSaving)
 */
function useHeldWhileSaving(value: boolean, isSaving: boolean): boolean {
  const [held, setHeld] = useState(value)
  if (!isSaving && held !== value) setHeld(value)
  return isSaving ? held : value
}

/**
 * The one line below the note: what happened to the writing, and at most one thing to do about it.
 *
 * Its height never changes, so background work cannot move the text above it. Unsaved writing comes
 * before every other message. {@link NativeEditor} leaves it out when the writer turned it off.
 * @example <NativeFooter {...props} />
 */
export function NativeFooter(props: FooterProps) {
  const isAtOpenLine = useSyncExternalStore(subscribeToCaret, () => {
    const field = props.field.current
    return (
      field !== null &&
      canFinishAt(field.value, field.selectionStart, field.selectionEnd)
    )
  })
  const isAtFinishedLine = useSyncExternalStore(subscribeToCaret, () => {
    const field = props.field.current
    return (
      field !== null && props.store.completionAt(field.selectionEnd) !== null
    )
  })
  const onlyFirstClick = useSingleClick()
  const canFinish = props.view === 'note' && !props.isNotesOnly && isAtOpenLine
  const isSaving = useSavingUntilRest(props.state.save)
  const canOpen = useHeldWhileSaving(isAtFinishedLine, isSaving)
  const { text, detail, isStrong, isFailure, isRoutine, actions } =
    describeStatus({ ...props, canFinish, canOpen, isSaving })
  return (
    <footer
      className="type-small flex h-10 shrink-0 items-center gap-2 border-t border-border pl-6 pr-2"
      // Another button can come to the place of Undo.
      onClickCapture={onlyFirstClick}
    >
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
          <FittingWords text={text} />
        </p>
        {detail && (
          <p className="truncate" title={detail}>
            <FittingWords text={detail} />
          </p>
        )}
      </div>
      {actions}
    </footer>
  )
}

/** Shortens a status for a window under 400px, where the button beside it says the rest.
 * @example shortWords('2 changes wait to sync') // => '2 changes to sync'
 */
const shortWords = (text: string): string =>
  text
    .replace(/^(Saved|Saving) on this Mac(…?)$/, '$1$2')
    .replace(/^Your (?:writing|notes) stays? on this Mac$/, 'Stays here')
    .replace(/ waits? to sync$/, ' to sync')
    .replace(/ Sign in to sync\.$/, '')
    .replace(/ your finished lines$/, '')

/** Shows a status in words that fit, so that none is cut in the middle in a narrow window.
 * Every text gets the same elements, so that the next status only changes the letters: see {@link useHeldWhileSaving}.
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

/** Somebody with more finished lines than this knows the way to Your year and the key of the window. */
const HINTS_UNTIL = 6

/** What the line below the note needs besides the state of LiveEditor. */
type StatusProps = FooterProps & {
  /** The caret is at a line that is not finished yet. */
  canFinish: boolean
  /** The caret is in a finished line that belongs to a record, or was there before the last letters. */
  canOpen: boolean
  /** From {@link useSavingUntilRest}. */
  isSaving: boolean
}

/** The message below the note, a quieter second line, and what stands at the right. */
interface Status {
  text: string
  detail?: string
  /** In ink: something good that is worth reading. */
  isStrong?: boolean
  isFailure?: true
  /** Only the state of saving and syncing, which changes all the time. */
  isRoutine?: true
  actions?: ReactNode
}

/** Tells whether a moment is on the day that the Mac has now.
 * @example isToday(Date.now()) // => true
 */
const isToday = (moment: number): boolean =>
  new Date(moment).toDateString() === new Date().toDateString()

/** Says that a line was just finished, with Undo beside it, while Undo is offered.
 * @returns The status, or null when something else is more useful now.
 * @example describeFinish(props) // => { text: 'Finished. It stays with today.', actions: <Button>Undo</Button> }
 */
function describeFinish(props: StatusProps): Status | null {
  const { state, main, store, view } = props
  // Details has Undo beside each line.
  const completion = view === 'details' ? undefined : justFinished(props)
  if (!completion) return null
  const isFirstTime = countFinished(main) <= 1
  // Beside the next line it would read as a word about that one. Command+Z still takes the finish back.
  // Only somebody who types their second line needs the key at once: see useHeldWhileSaving for the others.
  const isDue = isFirstTime || !props.isSaving
  if (isDue && !store.isAfterFinish() && props.canFinish) return null
  return {
    // "Finish again" gives a line of an earlier day its old time.
    text: isToday(completion.completedAt)
      ? 'Finished. It stays with today.'
      : 'Finished. It stays with its day.',
    isStrong: isFirstTime,
    ...(isFirstTime ? { detail: 'Type the next one.' } : {}),
    actions: (
      <Button
        variant="ghost"
        size="sm"
        className="text-[13px]"
        aria-label="Undo the last finished line"
        disabled={state.busy}
        onClick={() => void props.onUndo(completion)}
      >
        <Undo2 aria-hidden="true" />
        Undo
      </Button>
    ),
  }
}

/** Picks what the line below the note says; the first case that applies wins.
 * @example describeStatus(props) // => { text: 'Saved on this Mac', actions: <NextStep {...props} /> }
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
  const sync = syncCopy(main.sync, props.canFinish)
  return {
    text: saveCopy(state, main, props.isSaving),
    isRoutine: true,
    // A device that was never attached (or deliberately signed out) shows only the save line.
    // Details says it above its lists.
    ...(sync && view !== 'details' ? { detail: sync } : {}),
    actions:
      // An open line comes first. The sign on Details still leads to the login.
      main.sync.state === 'sign-in-to-sync' && !props.canFinish ? (
        view !== 'details' && <SignInButton {...props} />
      ) : (
        <NextStep {...props} />
      ),
  }
}

/** Counts the finished lines that this Mac knows about, to tell a new person from everybody else.
 * Lines from before are in the archive; without an account, all of them count as pending.
 * @example countFinished(main) // => 1
 */
export function countFinished({ workspace }: FooterProps['main']): number {
  const { eligibleUndoCount, pendingCount, today } = workspace
  return Math.max(eligibleUndoCount, pendingCount, today.total)
}

/** Offers what comes next in the note: to finish a line, by pointer or with the key it names.
 *
 * After the first lines it leads to Your year and says how to get this window back, because the
 * window has no icon of its own.
 * @example <NextStep {...props} />
 */
function NextStep({
  state,
  main,
  view,
  isNotesOnly,
  canFinish,
  hasSeenYear,
  shortcut,
  canOpen,
  onFinishLine,
  onOpenLine,
  onYear,
}: StatusProps) {
  const finished = countFinished(main)
  if (view !== 'note' || isNotesOnly) return null
  if (canFinish)
    return (
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 text-[13px]"
        disabled={state.exitPending}
        onClick={onFinishLine}
      >
        Finish the line
        <kbd
          className={cn(
            'font-sans font-normal text-muted-foreground',
            // Once the key was used, a narrow window needs the room for the words at the left.
            finished > 0 && 'max-[400px]:hidden',
          )}
        >
          {finishKeys()}
        </kbd>
      </Button>
    )
  // Someone with an account has used CoreLive before, and so has whoever finished more than a few lines.
  // The two hints take turns, also for somebody who finishes a whole list at once.
  if (main.sync.boundEmail !== null || finished > HINTS_UNTIL)
    return canOpen ? (
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 text-[13px]"
        onClick={onOpenLine}
      >
        Open the line again
      </Button>
    ) : null
  // Whoever closes the window before the first line has to know the way back.
  if (finished === 0 && state.text !== '') return null
  if (!hasSeenYear && finished % 2 === 1)
    return (
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 text-[13px]"
        onClick={onYear}
      >
        {/* In a narrow window the button above is only this sign. */}
        <CalendarDays className="min-[440px]:hidden" aria-hidden="true" />
        See it in Your year
        <kbd className="font-sans font-normal text-muted-foreground max-[400px]:hidden">
          ⌘Y
        </kbd>
      </Button>
    )
  if (!shortcut) return null
  return (
    <p className="shrink-0 pr-3 text-right leading-4 text-muted-foreground">
      <kbd className="font-sans font-medium text-foreground">
        {formatAcceleratorForDisplay(shortcut, 'darwin')}
      </kbd>{' '}
      shows and hides <span className="max-[400px]:hidden">this window</span>
      <span className="min-[401px]:hidden">it</span>
    </p>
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
  const completion = props.hasStatusLine ? undefined : justFinished(props)
  const failed = state.save === 'failed'
  const attention = describeAttention(props)
  // Both views are empty before the first line, so they wait in a quieter color, as wide as later.
  const quiet =
    countFinished(props.main) === 0 && !attention
      ? 'text-muted-foreground'
      : undefined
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
      {completion && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Undo the last finished line"
          title="Undo the last finished line"
          disabled={state.busy}
          onClick={() => void props.onUndo(completion)}
        >
          <Undo2 aria-hidden="true" />
        </Button>
      )}
      <Button
        ref={detailsButton}
        className={cn('px-2.5 aria-expanded:bg-accent', quiet)}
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
        className={cn('px-2.5 aria-expanded:bg-accent', quiet)}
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

/** Keeps the state of CoreLive Dashboard apart from the safety of the writing on this Mac.
 * Returns an empty string for a local-only Mac so no sync line is rendered.
 * @param sync - Attachment and sync state published by main.
 * @param isBusy - "Finish the line" stands at the right, so the sentence cannot ask for the login there.
 * @returns The sync line copy, or '' when nothing should be shown.
 * @example syncCopy({ state: 'synced', waitingCount: 0, lastSyncedAt: null, boundEmail: null }, false)
 */
function syncCopy(sync: OfflineSyncStatus, isBusy: boolean): string {
  const count = sync.waitingCount
  const pending =
    count === 0
      ? ''
      : `${count} ${count === 1 ? 'change waits' : 'changes wait'} to sync`
  return {
    'local-only': '',
    waiting: pending ? `Offline. ${pending}` : 'Offline',
    syncing: 'Syncing with CoreLive Dashboard…',
    'sign-in-to-sync': sync.boundEmail
      ? isBusy
        ? 'Your session ended.'
        : 'Your session ended. Sign in to sync.'
      : 'Sign in to sync your finished lines',
    synced: pending || 'Synced with CoreLive Dashboard',
  }[sync.state]
}

/** Announces an actual action result and offers optional navigation after cross-category restoration.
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
    <div className="flex min-h-10 items-center gap-2 pl-6 pr-2">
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
  const hasAction =
    feedback.categoryId !== undefined ||
    feedback.onShowFiles ||
    feedback.onFinishAgain ||
    feedback.onUndo
  // An empty element would go away with the next letter: see useHeldWhileSaving.
  if (!hasAction && !canDismiss) return null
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
      {feedback.onFinishAgain && (
        <Button
          variant="ghost"
          size="sm"
          className="text-[13px]"
          onClick={feedback.onFinishAgain}
        >
          Finish again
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
          {feedback.undoes === 'move' ? 'Undo move' : 'Undo'}
        </Button>
      )}
      {canDismiss && <DismissButton onDismiss={onDismiss} />}
    </div>
  )
}

/** Puts a message away that has no time limit.
 * @example <DismissButton onDismiss={dismiss} />
 */
function DismissButton({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-8 shrink-0"
      aria-label="Dismiss message"
      title="Dismiss"
      onClick={onDismiss}
    >
      <X aria-hidden="true" />
    </Button>
  )
}
