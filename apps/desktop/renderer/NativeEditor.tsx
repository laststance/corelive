import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import type { LineCommand } from '@corelive/desktop-contract/offline-editor-api'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { rowAt } from '@corelive/live-editor/checkbox-lines'
import { getKeepLineIntent } from '@corelive/live-editor/keep-line'
import { DEFAULT_THEME_PREFERENCE } from '@corelive/live-editor/themes'
import { Button } from '@corelive/live-editor/ui/button'
import { ChevronLeft } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from 'react'
import { flushSync } from 'react-dom'

import { useCaretLine } from './caretLine'
import { getDraftInputLimit } from './editor/draftInputLimit'
import type {
  DurableEditorStore,
  DurableEditorSnapshot,
  UndoneLine,
} from './editor/DurableEditorStore'
import { useEditorInput } from './editor/editorInput'
import { SharedCategoryPicker } from './editor/SharedCategoryPicker'
import { SharedEditorSurface } from './editor/SharedEditorSurface'
import { TodayEmber } from './editor/TodayEmber'
import { useEditorTheme } from './editor/useEditorTheme'
import { useEditorWindowSettings } from './editor/useEditorWindowSettings'
import { WindowOptions } from './editor/WindowOptions'
import type { ListedLine } from './FinishedLineRow'
import { formatAcceleratorForDisplay } from './formatAcceleratorForDisplay'
import { lineName } from './lineName'
import { MoveToApplicationsLine } from './MoveToApplications'
import { NativeDetails } from './NativeDetails'
import {
  countFinished,
  NativeFooter,
  NativeHeaderActions,
  NativeStatusActions,
  type ActionFeedback,
  type ActionOutcome,
  type EditorView,
  type NextAfterResult,
} from './NativeFooter'
import { NativeStateScene } from './NativeStateScene'
import { GoBackContext, POPUP, useNoteKeyboard } from './noteKeyboard'
import type { OpenedLine } from './openedRows'
import { nameCategory } from './RepairDialog'
import { UpdateLine } from './UpdateLine'
import { YourYear } from './year/YourYear'

type ReadySnapshot = Extract<OfflineEditorSnapshot, { phase: 'ready' }>
/** How long an answer without a next step stays below the note. */
const ANSWER_MS = 5_000

/** The headings of the views, where the keyboard starts and where it goes back to. */
const VIEW_TITLES: Record<EditorView, string | null> = {
  note: null,
  details: 'completion-details-title',
  year: 'your-year-title',
}

/** Turns the answer of main into whether a window opened.
 * @example await didOpen(store.host.openSettings()) // => true
 */
const didOpen = async (opening: Promise<void>): Promise<boolean> =>
  opening.then(
    () => true,
    () => false,
  )

/** Leads from a view back to the note. It stands where the note has its category.
 * @example <BackToNote onBack={showNote} />
 */
function BackToNote({ onBack }: { onBack: () => void }) {
  return (
    <Button
      variant="ghost"
      className="gap-1 pr-3 pl-1.5"
      aria-label="Back to note"
      title="Back to note"
      onClick={onBack}
    >
      <ChevronLeft aria-hidden="true" />
      <span className="max-[359px]:hidden">Back to note</span>
    </Button>
  )
}

/** Tells whether the state of the writing has the line at the bottom. The result of a view stands at the same place,
 * and two lines there would be one too many.
 * @example hasWritingStatus('details', feedback, state) // => false
 */
const hasWritingStatus = (
  view: EditorView,
  result: ActionFeedback | null,
  { error, save }: DurableEditorSnapshot,
): boolean => view === 'note' || save === 'failed' || !(result || error)

/**
 * What stands below the note and its views: the save line at the lower edge, and above it news about the app itself.
 *
 * The save line so keeps its place under the pointer when news comes. The Tab key still reaches it first: Tab and
 * Return finish a line, and must never restart CoreLive.
 * @param result - What an action of a view over the note did. It stands in the place of the save line.
 * @example <LowerEdge api={api} status={statusProps} result={viewFeedback} onGoOn={goBack} />
 */
function LowerEdge({
  api,
  status,
  result,
  onGoOn,
}: {
  api: LiveEditorAPI
  status: ComponentProps<typeof NativeFooter>
  result: ActionFeedback | null
  /** Puts the focus back to the note, or to the view that covers it. */
  onGoOn: () => void
}) {
  const { view, state, hasStatusLine } = status
  const hasSaveLine = hasStatusLine && hasWritingStatus(view, result, state)
  return (
    <div className="flex shrink-0 flex-col-reverse">
      {hasSaveLine && <NativeFooter {...status} />}
      {/* The news would fall down to a result, under the pointer that has just pressed there, so it waits until the
          save line is back. */}
      <div hidden={hasStatusLine && !hasSaveLine}>
        {hasStatusLine && (
          <MoveToApplicationsLine
            api={api.place}
            store={status.store}
            main={status.main}
          />
        )}
        {/* Neither save nor sync, and without it nobody who turned the status off would hear of an update. */}
        <UpdateLine
          api={api}
          note={status.field}
          hasStatusLine={hasStatusLine}
          isUnsaved={state.save === 'failed' || status.retrying}
          onGoOn={onGoOn}
        />
      </div>
    </div>
  )
}

/** Leaves out the answers of the note above it: they are no news in Details, unless the note had no line to show them in.
 * @example feedbackOverNote(feedback, settings.liveEditorShowStatusBar)
 */
const feedbackOverNote = (
  feedback: ActionFeedback | null,
  hasStatusLine: boolean,
): ActionFeedback | null =>
  feedback?.origin === 'note' && !feedback.isProblem && hasStatusLine
    ? null
    : feedback

/** Mounts one durable store for the local document, with account transitions replacing the visible session.
 * @example <NativeEditor api={window.liveEditorAPI} store={store} />
 */
export function NativeEditor({
  api,
  store,
}: {
  api: LiveEditorAPI
  store: DurableEditorStore
}) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
  /** The open view and the session it belongs to; another account starts with its note. */
  const [opened, setOpened] = useState<{
    view: EditorView
    generation: number
  }>({ view: 'note', generation: 0 })
  /** View ▸ Your Year or View ▸ Details was chosen before the notes were open. */
  const [wanted, setWanted] = useState<EditorView | null>(null)
  /** The writer chose the recovery copy; its notes are not open yet. */
  const [isRecovering, setIsRecovering] = useState(false)
  /** The session that began with a recovery copy, whose note says so once. */
  const [recoveredGeneration, setRecoveredGeneration] = useState<number | null>(
    null,
  )
  const isOpening = snapshot.main.phase === 'opening'
  const onOpenEarly = useEffectEvent((view: EditorView) => {
    if (isOpening) setWanted(view)
  })
  // This listens before the store asks for its first snapshot, because main answers a waiting wish then.
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onOpenYear(() => onOpenEarly('year')), [store])

  useEffect(() => {
    return store.host.onOpenDetails(() => onOpenEarly('details'))
  }, [store])
  useEffect(() => {
    void store.connect()
    return (): void => store.disconnect()
  }, [store])
  useEditorTheme(
    snapshot.main.phase === 'ready'
      ? snapshot.main.workspace.preferences.theme
      : DEFAULT_THEME_PREFERENCE,
  )
  if (wanted && !isOpening) {
    setWanted(null)
    setOpened({ view: wanted, generation: snapshot.main.generation })
  }
  if (isRecovering && snapshot.main.phase === 'ready') {
    setIsRecovering(false)
    setRecoveredGeneration(snapshot.main.generation)
  }
  if (snapshot.main.phase !== 'ready') {
    const id = `${snapshot.main.generation}-${snapshot.main.phase}`
    return (
      <NativeStateScene
        key={id}
        snapshot={snapshot.main}
        host={store.host}
        close={async () => api.window.close()}
        onRecovering={setIsRecovering}
      />
    )
  }
  const { generation } = snapshot.main
  return (
    <PreparedEditor
      key={generation}
      api={api}
      store={store}
      state={snapshot}
      main={snapshot.main}
      view={opened.generation === generation ? opened.view : 'note'}
      isRecovered={recoveredGeneration === generation}
      onView={(view) => setOpened({ view, generation })}
    />
  )
}

/** Says which lines the ember counts, when it is not simply all lines of today.
 * @example getEmberContext(workspace.today, true) // => 'On this Mac' without an account
 */
function getEmberContext(
  today: { scope: string; stale: boolean },
  isOnline: boolean,
): string | undefined {
  if (today.scope === 'device') return 'On this Mac'
  return today.stale || !isOnline ? 'Account total · last confirmed' : undefined
}

/** Adapts the shared editor surface to durable IPC and same-window repair navigation.
 * Keeping the textarea mounted under Details and "Your year" preserves scroll, selection, IME and live draft identity.
 * @example <PreparedEditor api={api} store={store} state={state} main={main} view={view} onView={setView} />
 */
function PreparedEditor({
  api,
  store,
  state,
  main,
  view,
  isRecovered,
  onView,
}: {
  api: LiveEditorAPI
  store: DurableEditorStore
  state: DurableEditorSnapshot
  main: ReadySnapshot
  /** The notes come from the recovery copy that the writer just chose. */
  isRecovered: boolean
  view: EditorView
  onView: (view: EditorView) => void
}) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const detailsButton = useRef<HTMLButtonElement>(null)
  const yearButton = useRef<HTMLButtonElement>(null)
  const [retrying, setRetrying] = useState(false)
  const [feedback, setFeedback] = useState<ActionFeedback | null>(
    isRecovered
      ? {
          text: 'Your recovery copy is open.',
          origin: 'note',
          // The files that did not open can hold newer letters than the copy.
          onShowFiles: () => void store.host.showFiles(),
        }
      : null,
  )
  useEffect(() => {
    if (feedback?.expiresAt === undefined) return
    // Only this acknowledged message expires; later action feedback keeps its own lifetime.
    const timer = setTimeout(
      () => setFeedback((current) => (current === feedback ? null : current)),
      Math.max(0, feedback.expiresAt - Date.now()),
    )
    return (): void => clearTimeout(timer)
  }, [feedback])
  const [windowVersion, setWindowVersion] = useState(0)
  const getHost = useMemo(() => () => api, [api])
  const reportWindowError = useCallback(
    (message: string): void =>
      setFeedback({ text: message, isProblem: true, origin: 'note' }),
    [],
  )
  const refreshWindow = useCallback(
    (): void => setWindowVersion((version) => version + 1),
    [],
  )
  const windowSettings = useEditorWindowSettings(
    true,
    getHost,
    windowVersion,
    refreshWindow,
    reportWindowError,
  )
  /** Another note is being opened. Until it is there, the field still has the text of the one before, with its selection. */
  const isLeavingNote = useRef(false)
  const goBack = useNoteKeyboard(
    textarea,
    { title: VIEW_TITLES[view], onLeave: () => showNote() },
    isLeavingNote,
  )
  /** Closes a view. "Back to note" means writing on. */
  const showNote = (): void => {
    // The note that comes closes the view itself. The next letters would replace what is selected in the one before.
    if (isLeavingNote.current) return
    flushSync(() => onView('note'))
    goBack()
  }
  const focusWriting = useEffectEvent(() => {
    // A view over the note owns its focus until the user returns to writing, and so does an open category form.
    if (view === 'note' && !document.activeElement?.closest(POPUP)) goBack()
  })
  const onNativeShown = useEffectEvent((requestId?: string) => {
    if (requestId !== undefined) return
    refreshWindow()
    focusWriting()
  })
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onShown(onNativeShown), [store])
  const onFileOpened = useEffectEvent(() => {
    // Details would stay over the note of the file. A window that is only shown again keeps it.
    flushSync(() => {
      onView('note')
      // Its dialog goes too, and with it the refusal that it showed.
      store.dismissRefusal()
    })
    goBack()
  })
  const toggleYear = (): void => {
    if (view !== 'year') onView('year')
    else showNote()
  }
  const onRevealed = useEffectEvent(() => {
    // Whoever asks for LiveEditor wants to write, so the year of the last visit must not be in the way.
    if (view === 'year') showNote()
  })
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onRevealed(onRevealed), [store])
  const toggleDetails = (): void =>
    view === 'details' ? showNote() : onView('details')
  /** Counts the presses of Command+F while Details is open; each one leads to its search. */
  const [searchRequest, setSearchRequest] = useState(0)
  if (view !== 'details' && searchRequest !== 0) setSearchRequest(0)
  const onFind = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'f' || !event.metaKey || event.shiftKey) return
    if (document.querySelector(POPUP)) return
    event.preventDefault()
    if (view !== 'details') onView('details')
    setSearchRequest((count) => count + 1)
  })
  useEffect(() => {
    window.addEventListener('keydown', onFind)
    return (): void => window.removeEventListener('keydown', onFind)
  }, [])
  const onOpenYear = useEffectEvent((canClose: boolean) => {
    // A form that is open would lose what was typed. The key of the menu also reaches past a dialog.
    if (document.querySelector(POPUP)) return
    if (canClose || view !== 'year') toggleYear()
  })
  const onOpenDetails = useEffectEvent((canClose: boolean) => {
    if (document.querySelector(POPUP)) return
    if (canClose || view !== 'details') toggleDetails()
  })
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onOpenYear(onOpenYear), [store])
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onOpenDetails(onOpenDetails), [store])
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onFileOpened(onFileOpened), [store])
  useLayoutEffect(() => {
    // Focus after the first render and after a matching flush release re-enables the DOM field.
    if (!state.exitPending) focusWriting()
  }, [state.exitPending])
  const { workspace } = main
  const { settings } = workspace.preferences
  const caretLine = useCaretLine(textarea, store, main)
  const online =
    main.sync.state !== 'waiting' && main.sync.state !== 'sign-in-to-sync'
  const isNotesOnly = workspace.categories.some(
    (category) =>
      category.id === workspace.selectedCategoryId && category.notesOnly,
  )
  /** Answers a key that can do nothing here, because without a word it looks broken. */
  const answerKey = (text: string, onUndo?: () => void): void =>
    setFeedback({
      text,
      origin: 'note',
      expiresAt: Date.now() + ANSWER_MS,
      ...(onUndo ? { onUndo } : {}),
    })
  const input = useEditorInput({
    ref: textarea,
    value: state.text,
    isNotesOnly,
    isAfterFinish: () => store.isAfterFinish(),
    isFinishingAt: (caret) => store.isFinishingAt(caret),
    hasCheckMarks: !isNotesOnly && !settings.liveEditorClearOnComplete,
    onChange: (text, range) => {
      // Whoever writes on has read the answer, and Command+Z belongs to the new letters now.
      if (feedback?.expiresAt !== undefined || feedback?.onUndo)
        setFeedback(null)
      store.edit(text, range)
    },
    onKeep: (field, caret) => {
      if (state.exitPending) return
      const { value, selectionStart, selectionEnd } = field
      // The result of an earlier Undo beside the new line would read as one result.
      setFeedback(null)
      if (selectionStart !== selectionEnd) {
        void store
          .completeLines(selectionStart, selectionEnd)
          .then(({ hasOpenLine, finished }) => {
            if (!hasOpenLine)
              answerKey('There is no open line in the selection.')
            if (finished.length === 0) return
            // Lines that stay selected would be replaced by the next letters. Without a selection, somebody wrote on already.
            if (field.selectionStart !== field.selectionEnd) {
              const { row, start } = rowAt(field.value, field.selectionEnd)
              const caret = start + row.length
              field.setSelectionRange(caret, caret)
              store.setSelection({
                start: caret,
                end: caret,
                direction: 'none',
              })
            }
            if (finished.length > 1)
              setFeedback({
                text: `${finished.length} lines finished.`,
                origin: 'note',
                onUndo: () => void undoTogether(finished),
              })
          })
        return
      }
      const intent = getKeepLineIntent(value, caret)
      if (!intent) answerKey('Write a line first.')
      else if (
        intent.kind === 'checked' &&
        !settings.liveEditorClearOnComplete
      ) {
        const completionId = store.completionAt(caret)
        answerKey(
          'This line is finished already.',
          completionId ? () => void undo({ id: completionId }) : undefined,
        )
      }
      void store.completeAt(caret)
    },
    onUndoFinish: () => {
      const line = store.lastFinish()
      if (!line) return false
      void undo(line)
      return true
    },
    onRedoFinish: () => {
      const isRedone = store.redoFinish()
      if (isRedone) setFeedback(null)
      return isRedone
    },
    onSelection: (selection) => {
      // Its Undo belongs to the lines where the caret was.
      if (feedback?.onUndo && store.hasCaretMoved(selection)) setFeedback(null)
      store.setSelection(selection)
    },
    onComposition: (composing) => store.setComposing(composing),
  })
  const onLine = useEffectEvent((command: LineCommand) => {
    // A form that is open would lose what was typed, and its keyboard.
    if (document.querySelector(POPUP)) return
    if (command === 'finish') {
      // The caret is in the note. The menu is there in a view over it too.
      if (view === 'note') input.handleKeepLineClick()
      return
    }
    showNote()
    if (!isLeavingNote.current && !state.exitPending) input.startNewLine()
  })
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onLine(onLine), [store])
  // Native commands may mark, clear, restore or switch rows; restore only the store's rebased selection.
  useLayoutEffect(() => {
    const field = textarea.current
    if (!field) return
    const selection = store.getSelection()
    field.setSelectionRange(selection.start, selection.end, selection.direction)
  }, [store, state.selectionRevision])
  useLayoutEffect(() => {
    const field = textarea.current
    // The caret of a list of lines stands at its end, so the end has to be in sight when the note opens.
    if (!field) return
    if (field.selectionStart === field.value.length)
      field.scrollTop = field.scrollHeight
    else if (field === document.activeElement) {
      // Taking the focus again scrolls to a caret that was kept from the last start.
      field.blur()
      field.focus()
    }
  }, [workspace.selectedCategoryId])
  const select = useCallback(
    async (categoryId: string): Promise<void> => {
      // Whoever chooses the note that is open stays in it.
      isLeavingNote.current = categoryId !== workspace.selectedCategoryId
      const isOpen = await store.command({
        type: 'select',
        commandId: crypto.randomUUID(),
        categoryId,
      })
      isLeavingNote.current = false
      if (isOpen) {
        onView('note')
        requestAnimationFrame(goBack)
      }
    },
    [store, onView, goBack, workspace.selectedCategoryId],
  )

  /** Takes back the lines that were finished together, from the last to the first. */
  const undoTogether = async (finished: string[]): Promise<void> => {
    setFeedback(null)
    let opened = 0
    for (const id of [...finished].reverse())
      if ((await store.undo(id)) !== null) opened++
    setFeedback({
      text:
        opened === 1
          ? 'The line is open again.'
          : `${opened} lines are open again.`,
      origin: 'note',
      expiresAt: Date.now() + ANSWER_MS,
    })
    goBack()
  }

  /** Opens the line of the note that the save line or Command+Z means. */
  const undo = async ({ id }: Pick<UndoneLine, 'id'>): Promise<void> => {
    const pressedButton = document.activeElement
    const noteId = await store.undo(id)
    if (noteId === null) {
      // An earlier result beside the error would read as one. A newer one stays.
      setFeedback((current) => (current === feedback ? null : current))
      return
    }
    // Somebody can have gone to another category while the answer was on its way.
    const answered = store.getSnapshot().main
    const { categories, selectedCategoryId } =
      answered.phase === 'ready' ? answered.workspace : workspace
    const isHere = noteId === selectedCategoryId
    setFeedback({
      text: isHere
        ? 'The line is open again.'
        : `The line is open again in ${nameCategory(categories, noteId)}.`,
      origin: 'note',
      ...(isHere ? {} : { categoryId: noteId }),
      expiresAt: Date.now() + ANSWER_MS,
    })
    // The pressed button goes away with its message, and the writer goes on in the note. Someone who went on
    // to another control meanwhile stays there.
    const focused = document.activeElement
    if (focused === pressedButton || focused === document.body) goBack()
  }
  /** What Details and Your year do with a line. Its row says what became of it. */
  const lineActions = {
    onUndo: async ({
      id,
    }: Pick<UndoneLine, 'id'>): Promise<OpenedLine | null> => {
      setFeedback(null)
      const noteId = await store.undo(id)
      if (noteId === null) return null
      return {
        noteId,
        // With "Clear finished lines", every line leaves the note, so a new one is no news.
        isNewLine:
          store.hasWrittenNewLine() && !settings.liveEditorClearOnComplete,
      }
    },
    onFinishAgain: async (
      line: Pick<UndoneLine, 'id'>,
      noteId: string,
      againId: string,
    ): Promise<boolean> => {
      const result = await store.finishAgain(line, noteId, againId)
      setFeedback(
        result === 'finished'
          ? null
          : {
              text:
                result === 'in-note'
                  ? 'Finished again, with its old time. Its category could not be changed.'
                  : 'Could not finish it again. Its text is safe in your note.',
              origin: view,
            },
      )
      return result !== 'refused'
    },
    onMove: async (line: ListedLine, categoryId: string): Promise<void> => {
      setFeedback(null)
      const moveTo = async (destination: string): Promise<boolean> =>
        store.command({
          type: 'moveCompletion',
          commandId: crypto.randomUUID(),
          completionId: line.id,
          categoryId: destination,
        })
      if (!(await moveTo(categoryId))) return
      const { categories } = workspace
      const before = categories.find(({ id }) => id === line.categoryId)
      const canGoBack = before && !before.removed && !before.historical
      const name = lineName(line.title)
      const moveBack = async (destination: string): Promise<void> => {
        setFeedback(null)
        const now = await store.host
          .finishedLine(main.generation, line.id)
          .catch(() => null)
        // An agent or CoreLive Dashboard can have moved it on. That is the newer choice.
        const isStillThere = now?.categoryId === categoryId
        if (isStillThere && !(await moveTo(destination))) return
        setFeedback({
          text: isStillThere
            ? `${name} is in ${nameCategory(categories, destination)} again.`
            : `${name} was changed since, so it stays as it is.`,
          origin: view,
        })
      }
      const moved = before
        ? `${name} moved from ${nameCategory(categories, before.id)} to ${nameCategory(categories, categoryId)}.`
        : `${name} moved to ${nameCategory(categories, categoryId)}.`
      setFeedback({
        text: moved,
        origin: view,
        ...(canGoBack
          ? {
              onUndo: () => void moveBack(before.id),
            }
          : {}),
      })
    },
    onOpenNote: async (categoryId: string): Promise<void> => select(categoryId),
  }
  /** Shows what an action of a view over the note did, with a way back or to its file when there is one. */
  const announce = (text: string, next: NextAfterResult = {}): void =>
    setFeedback({ text, origin: view, ...next })
  const run = async (
    operation: () => Promise<unknown>,
    outcome?: ActionOutcome,
  ): Promise<void> => {
    const failure =
      outcome?.failure ?? 'Could not complete that action. Please try again.'
    try {
      const result = await operation()
      const text = result === false ? failure : outcome?.success
      if (outcome && text !== undefined)
        setFeedback({
          text,
          origin: view,
          ...(result !== false && outcome.durationMs !== undefined
            ? { expiresAt: Date.now() + outcome.durationMs }
            : {}),
        })
    } catch {
      setFeedback({ text: failure, origin: view })
    }
  }
  const retrySave = async (): Promise<void> => {
    if (retrying) return
    setRetrying(true)
    try {
      await store.retry()
    } finally {
      setRetrying(false)
      // The pressed button is gone with its message. Someone in Details keeps the place there.
      if (view === 'note') goBack()
    }
  }
  const statusProps = {
    retrying,
    onRetry: retrySave,
    state,
    main,
    store,
    view,
    hasStatusLine: settings.liveEditorShowStatusBar,
    isNotesOnly,
    shortcut: windowSettings.shortcut,
    field: textarea,
    caretLine,
    onFinishLine: input.handleKeepLineClick,
    detailsButton,
    onDetails: toggleDetails,
    yearButton,
    onYear: (): void => toggleYear(),
    feedback,
    onDismiss: (): void => setFeedback(null),
    onSelect: select,
    onUndo: undo,
    run,
  }
  const viewFeedback = feedbackOverNote(
    feedback,
    settings.liveEditorShowStatusBar,
  )
  const today = workspace.today
  const emberContext = getEmberContext(today, online)

  /** Leads from an empty year to a note where Command+Enter finishes a line. */
  const writeLine = (): void => {
    const target = isNotesOnly
      ? workspace.categories.find(
          (category) =>
            !category.notesOnly && !category.removed && !category.historical,
        )
      : undefined
    if (target) void select(target.id)
    else showNote()
  }

  // Migration placeholders are never selectable or editable (Settings > Categories hides them too).
  const pickerCategories = workspace.categories.filter(
    (category) => !category.historical,
  )
  // A selected placeholder is named on the trigger only, so Manage categories never offers it.
  const selectedPlaceholderName = workspace.categories.find(
    (category) =>
      category.historical && category.id === workspace.selectedCategoryId,
  )?.name

  return (
    <GoBackContext value={goBack}>
      <SharedEditorSurface
        noteMaxLength={getDraftInputLimit(workspace.draft)}
        windowOptions={
          <WindowOptions
            windowSettings={windowSettings}
            error={feedback?.isProblem ? feedback.text : null}
            shortcut={windowSettings.shortcut}
            onOpenSettings={async () => didOpen(store.host.openSettings())}
            onOpenHelp={async () => didOpen(store.host.openDocumentation())}
          />
        }
        textareaProps={input.textareaProps}
        // Keep mode ("Clear finished lines" off) leaves finished rows in place, struck through.
        strikeFinishedLines={!settings.liveEditorClearOnComplete}
        isNotesOnly={isNotesOnly}
        isFirstStart={countFinished(main) === 0}
        settings={settings}
        categoryCount={workspace.categories.length}
        categoryPicker={
          view === 'note' ? (
            <SharedCategoryPicker
              categories={pickerCategories}
              activeCategoryId={workspace.selectedCategoryId}
              unlistedActiveCategoryName={selectedPlaceholderName}
              onCategoryValueChange={(value) => void select(value)}
              onCategoryCommand={async (command) =>
                store.categoryCommand(command)
              }
              onCreated={showNote}
            />
          ) : (
            // The lists have the lines of all categories, so a category here would look like their filter.
            <BackToNote onBack={showNote} />
          )
        }
        ember={
          view === 'note' && settings.showTodayEmber ? (
            <TodayEmber
              count={today.total}
              compact
              contextLabel={emberContext}
              celebrationKey={state.notice?.id ?? null}
            />
          ) : undefined
        }
        nativeHeader={<NativeHeaderActions {...statusProps} />}
        nativeFooter={
          <LowerEdge
            api={api}
            status={statusProps}
            result={viewFeedback}
            onGoOn={goBack}
          />
        }
        details={
          view === 'year' ? (
            <YourYear
              store={store}
              main={main}
              busy={state.busy}
              lineActions={lineActions}
              onWrite={writeLine}
              error={state.error}
              feedback={viewFeedback}
              onDismiss={() => setFeedback(null)}
              onSelect={select}
            />
          ) : view === 'details' ? (
            <NativeDetails
              key={main.generation}
              store={store}
              main={main}
              busy={state.busy}
              actions={<NativeStatusActions {...statusProps} />}
              error={state.error}
              feedback={viewFeedback}
              onDismiss={() => setFeedback(null)}
              lineActions={lineActions}
              onSelect={select}
              onFeedback={announce}
              onWrite={writeLine}
              searchRequest={searchRequest}
            />
          ) : undefined
        }
        isCategoryListPending={false}
        isCategoryListError={false}
        isLiveEditorConfigReady
        activeCategoryId={workspace.selectedCategoryId}
        isNoteFieldDisabled={state.exitPending}
        handleKeepLineClick={input.handleKeepLineClick}
        closeWindow={() => void run(async () => api.window.close())}
        closeHint={
          windowSettings.shortcut
            ? `Close LiveEditor. ${formatAcceleratorForDisplay(windowSettings.shortcut, 'darwin')} brings it back.`
            : undefined
        }
      />
    </GoBackContext>
  )
}
