import type {
  OfflineCompletion,
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { Button } from '@corelive/live-editor/ui/button'
import { AlertCircle, Undo2, X } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'

import type {
  DurableEditorSnapshot,
  DurableEditorStore,
} from './editor/DurableEditorStore'

export type ActionFeedback = {
  text: string
  categoryId?: string
  expiresAt?: number
  /** The pressed Undo button. It goes away with its row, so {@link NativeDetails} moves the focus to the message. */
  undoneBy?: Element | null
  /** Something the writer asked for did not happen, so the header asks for a look into Details. */
  isProblem?: true
}
export type ActionOutcome = {
  success: string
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
  detailsButton: RefObject<HTMLButtonElement | null>
  onDetails: () => void
  yearButton: RefObject<HTMLButtonElement | null>
  onYear: () => void
  feedback: ActionFeedback | null
  onDismiss: () => void
  onSelect: (id: string) => Promise<void>
  onUndo: (completion: OfflineCompletion) => Promise<void>
  run: (
    operation: () => Promise<unknown>,
    outcome?: ActionOutcome,
  ) => Promise<void>
}

/** Keeps routine save and sync text within a fixed 48px footprint.
 * Actions live in the header and Details, so background work cannot resize writing.
 * @example <NativeFooter {...props} />
 */
export function NativeFooter(props: FooterProps) {
  return (
    <footer
      className="offline-status-footer h-12 shrink-0 overflow-hidden py-1 font-sans text-xs"
      aria-label="Writing status"
      role="status"
      aria-live="polite"
    >
      {/* A long file name is cut; the tooltip has it whole. */}
      <p
        className="truncate leading-5"
        title={saveCopy(props.state, props.main.workspace)}
      >
        {saveCopy(props.state, props.main.workspace)}
      </p>
      {/* A device that was never attached (or deliberately signed out) shows only the save line. */}
      {syncCopy(props.main.sync) && (
        <p className="truncate leading-5 text-muted-foreground">
          {syncCopy(props.main.sync)}
        </p>
      )}
    </footer>
  )
}

/** Provides the same recovery entry and Undo slot in every save/sync state.
 * {@link PreparedEditor} keeps this mounted independently of footer visibility.
 * @example <NativeHeaderActions {...props} />
 */
export function NativeHeaderActions(props: FooterProps) {
  const { state, main, view, detailsButton, onDetails, yearButton, onYear } =
    props
  const completion = state.notice
    ? main.workspace.recentUndo.find((entry) => entry.id === state.notice?.id)
    : undefined
  const failed = state.save === 'failed'
  // Only Details shows it, and nobody looks there without a sign.
  const hasProblem = props.feedback?.isProblem === true
  const attention =
    main.sync.state === 'sign-in-to-sync' ||
    Boolean(state.error) ||
    main.workspace.blockedCount > 0 ||
    hasProblem
  const label = props.retrying
    ? 'Saving'
    : failed
      ? state.busy
        ? 'Saving'
        : 'Not saved'
      : attention
        ? 'Attention'
        : 'Details'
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
    <div className="flex shrink-0 items-center gap-1">
      <Button
        ref={detailsButton}
        className="h-11 w-24 px-2"
        variant="ghost"
        aria-expanded={view === 'details'}
        aria-controls="completion-details"
        aria-label={
          failed
            ? 'Not saved on this Mac. Open details and recovery'
            : hasProblem
              ? 'Something needs attention. Open details'
              : attention
                ? 'Completion updates need attention. Open details'
                : 'Details'
        }
        onClick={onDetails}
      >
        {label}
      </Button>
      <Button
        ref={yearButton}
        className="h-11 px-2"
        variant="ghost"
        aria-expanded={view === 'year'}
        aria-controls="your-year"
        onClick={onYear}
      >
        Your year
      </Button>
      <div className="size-11 shrink-0">
        {completion && (
          <Button
            className="size-11 p-0"
            variant="ghost"
            aria-label="Undo last completion"
            disabled={state.busy}
            onClick={() => void props.onUndo(completion)}
          >
            <Undo2 className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>
      <span ref={recovery} className="sr-only" role="status" />
      <span className="sr-only" role="alert">
        {failed
          ? 'Not saved on this Mac. Open Details to retry or copy your writing.'
          : (state.error ?? '')}
      </span>
      <span className="sr-only" role="status">
        {view === 'note' && props.feedback
          ? 'Action result available in Details.'
          : ''}
      </span>
    </div>
  )
}

/** Retains recovery and save feedback inside the existing scrollable Details pane.
 * @example <NativeStatusActions {...props} />
 */
export function NativeStatusActions(props: FooterProps) {
  return (
    <div className="space-y-3 border-b border-border pb-3">
      <SaveStatus {...props} />
      <SyncStatus {...props} />
      <CompletionFeedback {...props} />
    </div>
  )
}

/** Describes local persistence without implying that pending writing is durable.
 * A note with a file also says whether the file holds the newest text.
 * @example saveCopy(state, main.workspace)
 */
function saveCopy(
  state: DurableEditorSnapshot,
  workspace: FooterProps['main']['workspace'],
): string {
  if (state.save === 'failed') return 'Not saved on this Mac'
  if (state.save === 'saving') return 'Saving on this Mac…'
  const file = workspace.categories.find(
    (category) => category.id === workspace.selectedCategoryId,
  )?.file
  if (!file) return 'Saved on this Mac'
  const name = file.path.split('/').at(-1)
  return workspace.draft.revision === file.savedRevision
    ? `Saved on this Mac and in ${name}`
    : `Saved on this Mac. ⌘S writes ${name}`
}

/** Separates completion synchronization from local writing safety.
 * Returns an empty string for a local-only Mac so no sync line is rendered.
 * @param sync - Attachment and sync state published by main.
 * @returns The sync line copy, or '' when nothing should be shown.
 * @example syncCopy({ state: 'synced', waitingCount: 0, lastSyncedAt: null, boundEmail: null })
 */
function syncCopy(sync: OfflineSyncStatus): string {
  const count = sync.waitingCount
  const pending =
    count === 0
      ? 'No completion updates pending'
      : `${count} completion ${count === 1 ? 'update' : 'updates'} pending`
  return {
    'local-only': '',
    waiting: `Offline · ${pending}`,
    syncing: 'Syncing completion updates…',
    'sign-in-to-sync': 'Sign in to sync completions',
    synced: pending,
  }[sync.state]
}

/** Keeps failed-save recovery beside its label; sync prompts never compete with unsafe local writing.
 * @example <SaveStatus {...props} />
 */
function SaveStatus({
  state,
  main,
  store,
  run,
  retrying,
  onRetry,
}: FooterProps) {
  if (state.save === 'failed' || retrying)
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p className="flex items-center gap-1 font-medium text-foreground">
          <AlertCircle
            className="size-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          {retrying ? 'Saving on this Mac…' : 'Not saved on this Mac'}
        </p>
        <div className="flex flex-wrap gap-1">
          <Button
            className="offline-action"
            size="sm"
            variant="ghost"
            disabled={state.busy || retrying}
            onClick={() => void onRetry()}
          >
            Retry
          </Button>
          <Button
            className="offline-action"
            size="sm"
            variant="ghost"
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
          {state.unsavedCategoryCount > 0 && (
            <Button
              className="offline-action"
              size="sm"
              variant="ghost"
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
  return (
    <p className="text-muted-foreground">{saveCopy(state, main.workspace)}</p>
  )
}

/** Names the synchronized object explicitly so pending completions cannot imply draft CloudSync.
 * @example <SyncStatus {...props} />
 */
function SyncStatus({ main, store, run }: FooterProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
      {syncCopy(main.sync) && <p>{syncCopy(main.sync)}</p>}
      {main.sync.state === 'sign-in-to-sync' && (
        <Button
          className="offline-action"
          variant="ghost"
          size="sm"
          onClick={() => void run(async () => store.host.signIn())}
        >
          Sign in
        </Button>
      )}
    </div>
  )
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
    <div className="flex items-center">
      {/* The space above and below stands here: on the text it would show the top of a third line. */}
      <div className="min-w-0 flex-1 py-1.5 text-xs">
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
      {feedback?.categoryId !== undefined && (
        <Button
          className="offline-action"
          variant="ghost"
          size="sm"
          onClick={() => void onSelect(feedback.categoryId!)}
        >
          View
        </Button>
      )}
      {feedback && (
        <Button
          className="offline-action"
          variant="ghost"
          size="sm"
          aria-label="Dismiss message"
          title="Dismiss"
          onClick={onDismiss}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

/** Shows only an acknowledged local completion; the store and its feedback timer own its lifetime.
 * @example <CompletionFeedback {...props} />
 */
function CompletionFeedback({ state, main, store, onUndo }: FooterProps) {
  if (!state.notice) return null
  const completion = main.workspace.recentUndo.find(
    (entry) => entry.id === state.notice?.id,
  )
  if (!completion) return null
  return (
    <div className="flex flex-wrap items-center gap-x-2 border-t border-border">
      <p className="min-w-0 flex-1 truncate" title={completion.title}>
        Kept: {completion.title}
      </p>
      <Button
        className="offline-action"
        variant="ghost"
        size="sm"
        disabled={state.busy}
        onClick={() => void onUndo(completion)}
      >
        Undo
      </Button>
      <Button
        className="offline-action"
        variant="ghost"
        size="sm"
        aria-label="Dismiss completion"
        onClick={() => store.dismissNotice()}
      >
        Dismiss
      </Button>
    </div>
  )
}
