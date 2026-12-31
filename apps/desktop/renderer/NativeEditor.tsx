import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { getCategoryPath } from '@corelive/live-editor/categoryHierarchy'
import { lineStartOffset, rowAt } from '@corelive/live-editor/checkbox-lines'
import { getKeepLineIntent } from '@corelive/live-editor/keep-line'
import { canHideLineMarks, lineMarkAt } from '@corelive/live-editor/line-marks'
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
} from 'react'
import { flushSync } from 'react-dom'

import { getDraftInputLimit } from './editor/draftInputLimit'
import type {
  DurableEditorStore,
  DurableEditorSnapshot,
} from './editor/DurableEditorStore'
import { useEditorInput } from './editor/editorInput'
import type { UndoneLine } from './editor/noteHistory'
import { SharedCategoryPicker } from './editor/SharedCategoryPicker'
import { SharedEditorSurface } from './editor/SharedEditorSurface'
import { TodayEmber } from './editor/TodayEmber'
import { useEditorTheme } from './editor/useEditorTheme'
import { useEditorWindowSettings } from './editor/useEditorWindowSettings'
import { WindowOptions } from './editor/WindowOptions'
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
import { YourYear } from './year/YourYear'

type ReadySnapshot = Extract<OfflineEditorSnapshot, { phase: 'ready' }>
/** How long the answer to a key that had nothing to do stays. */
const KEY_ANSWER_MS = 3000
/** An open dialog, menu or form over the editor. */
const POPUP = '[role=dialog], [data-slot=popover-content]'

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
      className="gap-1 pl-1.5 pr-3"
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
      onView={(view) => {
        // Details and Your year show the words of the records.
        if (view !== 'note') void store.settleCorrections()
        setOpened({ view, generation })
      }}
    />
  )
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
  const [hasSeenYear, setHasSeenYear] = useState(view === 'year')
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
  const focusWriting = useEffectEvent(() => {
    // A view over the note owns its focus until the user returns to writing, and so does an open category form.
    if (view === 'note' && !document.activeElement?.closest(POPUP))
      textarea.current?.focus({ preventScroll: true })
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
    textarea.current?.focus()
  })
  /** Closes a view. The caret goes to the note, because "Back to note" means writing on: a focus on the button would take the next letters. */
  const showNote = (): void => {
    flushSync(() => onView('note'))
    textarea.current?.focus()
  }
  const toggleYear = (): void => {
    if (view !== 'year') {
      setHasSeenYear(true)
      onView('year')
    } else showNote()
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
      expiresAt: Date.now() + KEY_ANSWER_MS,
      ...(onUndo ? { onUndo } : {}),
    })
  const input = useEditorInput({
    ref: textarea,
    value: state.text,
    isNotesOnly,
    isAfterFinish: () => store.isAfterFinish(),
    isJustFinished: () => store.isJustFinished(),
    isCorrecting: (caret) => store.isCorrecting(caret),
    isFinishing: (caret) => store.isFinishing(caret),
    hasCheckMarks:
      !isNotesOnly &&
      !settings.liveEditorClearOnComplete &&
      canHideLineMarks(state.text),
    onOpenAgain: (rowStart) => {
      const { row } = rowAt(state.text, rowStart)
      // Without words there is no line to open, only a sign that is left over.
      if (row.trim() === '- [x]') return false
      void openLine(rowStart)
      return true
    },
    onChange: (text, range) => {
      // Whoever writes has read the answer to the last key.
      if (feedback?.expiresAt !== undefined) setFeedback(null)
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
                text: `${finished.length} lines finished. They stay with today.`,
                origin: 'note',
                expiresAt: Date.now() + settings.liveEditorToastDurationMs,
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
          completionId ? () => void undoTogether([completionId]) : undefined,
        )
      }
      void store.completeAt(caret)
    },
    onUndo: () => takeStepBack(),
    onRedo: () => takeStepAgain(),
    onSelection: (selection) => store.setSelection(selection),
    onComposition: (composing) => store.setComposing(composing),
  })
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
  useEffect(() => {
    if (!state.notice) return
    const timer = setTimeout(
      () => store.dismissNotice(),
      Math.max(0, state.notice.undoUntil - Date.now() + 1),
    )
    return (): void => clearTimeout(timer)
  }, [state.notice, store])

  const select = useCallback(
    async (categoryId: string): Promise<void> => {
      await store.settleCorrections()
      if (
        await store.command({
          type: 'select',
          commandId: crypto.randomUUID(),
          categoryId,
        })
      ) {
        onView('note')
        requestAnimationFrame(() => textarea.current?.focus())
      }
    },
    [store, onView],
  )

  const finishAgain = async (
    line: UndoneLine,
    noteId: string,
  ): Promise<void> => {
    const result = await store.finishAgain(line, noteId)
    setFeedback({
      text: {
        finished: 'Finished again, with its old time.',
        'in-note':
          'Finished again, with its old time. Its category could not be changed.',
        refused: 'Could not finish it again. Its text is safe in your note.',
      }[result],
      origin: view,
      undoneBy: document.activeElement,
      ...(view === 'note'
        ? { expiresAt: Date.now() + settings.liveEditorToastDurationMs }
        : {}),
    })
    // The pressed button is gone with its message.
    if (view === 'note') textarea.current?.focus()
  }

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
      expiresAt: Date.now() + settings.liveEditorToastDurationMs,
    })
    textarea.current?.focus()
  }

  /** Takes a finish back and says so.
   * @param isPress - The check mark of the line was pressed, so Command+Z finishes it again.
   * @returns False when nothing was put back.
   */
  const undo = async (
    completion: UndoneLine,
    isPress = false,
  ): Promise<boolean> => {
    const pressedButton = document.activeElement
    const noteId = await store.undo(
      completion.id,
      isPress ? completion : undefined,
    )
    if (noteId === null) {
      // An earlier result beside the error would read as one. A newer one stays.
      setFeedback((current) => (current === feedback ? null : current))
      return false
    }
    // A category can get another name while the answer is on its way.
    const answered = store.getSnapshot().main
    const { categories, selectedCategoryId } =
      answered.phase === 'ready' ? answered.workspace : workspace
    const note = categories.find((entry) => entry.id === noteId)
    const isInNote = view === 'note'
    const isHere = noteId === selectedCategoryId
    setFeedback({
      text:
        isInNote && isHere
          ? 'The line is open again.'
          : `${lineName(completion.title)} is open again in ${note ? getCategoryPath(note, categories) : 'its category'}.`,
      origin: view,
      ...(isHere ? {} : { categoryId: noteId }),
      // Beside the note, a message only stays for a moment: the save status has its place there.
      ...(isInNote
        ? { expiresAt: Date.now() + settings.liveEditorToastDurationMs }
        : {}),
      ...(note && !note.notesOnly
        ? { onFinishAgain: () => void finishAgain(completion, noteId) }
        : {}),
      undoneBy: pressedButton,
    })
    // The pressed button goes away with its message, and the writer goes on in the note. Someone who went on
    // to another control meanwhile stays there.
    const focused = document.activeElement
    if (isInNote && (focused === pressedButton || focused === document.body))
      textarea.current?.focus()
    return true
  }
  /** Takes the last step of the note back, for Command+Z and Edit ▸ Undo. */
  const takeStepBack = (): void =>
    void store.inTurn(async () => {
      for (let step = store.lastStep(); step; step = store.lastStep()) {
        if (step.kind === 'finish') return undo(step.line)
        if (await store.takeBack(step)) return setFeedback(null)
        // Typing whose place is gone is left out. A refusal of main says why by itself.
        if (step.kind !== 'text') return
      }
      answerKey('There is nothing left to undo.')
    })
  /** Does it again, for Shift+Command+Z and Edit ▸ Redo. */
  const takeStepAgain = (): void =>
    void store.inTurn(async () => {
      if (await store.redoStep()) setFeedback(null)
      else answerKey('There is nothing left to redo.')
    })
  const onStep = useEffectEvent((step: 'undo' | 'redo') => {
    const { activeElement } = document
    const isField =
      activeElement instanceof HTMLInputElement || activeElement?.closest(POPUP)
    if (isField) document.execCommand(step)
    else if (view === 'note') {
      if (step === 'undo') takeStepBack()
      else takeStepAgain()
      // Details and Your year know the key.
    } else
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          metaKey: true,
          shiftKey: step === 'redo',
        }),
      )
  })
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- native event subscription, not a notification to a parent component
  useEffect(() => store.host.onStep(onStep), [store])
  /** The same for the Undo buttons, which have no use for the answer. */
  const undoLine = async (line: UndoneLine): Promise<void> => {
    await undo(line)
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
  /** Takes the finish of one line back: its record leaves the day, and its words stay where they are.
   * A press on its check mark asks for it, and delete before its first word.
   * @example await openLine(0)
   */
  const openLine = async (rowStart: number): Promise<void> => {
    const pressedText = textarea.current?.value ?? ''
    const pressedNote = workspace.selectedCategoryId
    // Without words there is no line to open, only a sign that is left over. Its record keeps the words it had.
    const hasWords = rowAt(pressedText, rowStart).row.trim() !== '- [x]'
    const id = hasWords ? store.completionAt(rowStart) : null
    if (id) {
      const found = store.finishedLineAt(rowStart)
      let isOpen = false
      // Command+Z right after the press waits for it.
      await store.inTurn(async () => {
        const line = await found
        // Without its time the line opens all the same, but nothing can finish it again as it was.
        isOpen = line
          ? await undo(line, true)
          : await undo({ id, title: null, completedAt: Date.now() })
      })
      // Any other answer than "there is no record" stands below the note, and the line stays finished.
      if (isOpen || !store.isRecordGone()) return
      store.dismissRefusal()
    }
    // A mark that was typed, came from a file, or lost its record on another Mac is only text.
    const field = textarea.current
    const mark = field && lineMarkAt(field.value, rowStart)
    // Another note, or other words, can be there by the time of the answer.
    const { main: answered } = store.getSnapshot()
    const isSameNote =
      answered.phase === 'ready' &&
      answered.workspace.selectedCategoryId === pressedNote &&
      field?.value === pressedText
    if (!field || !mark?.isFinished || !isSameNote) return
    field.focus()
    const { selectionStart: caret } = field
    field.setSelectionRange(mark.start, mark.end)
    // The browser deletes it, so that Command+Z brings it back like any typing.
    document.execCommand('delete')
    const back = caret < mark.end ? 0 : mark.end - mark.start
    field.setSelectionRange(caret - back, caret - back)
    setFeedback({
      text: 'The line is open again.',
      origin: 'note',
      expiresAt: Date.now() + settings.liveEditorToastDurationMs,
    })
  }
  /** Finishes the line beside whose box somebody pressed, or opens the one beside a check mark. */
  const pressLineSign = (rowIndex: number): void => {
    const field = textarea.current
    if (!field || state.exitPending) return
    const mark = lineMarkAt(field.value, lineStartOffset(field.value, rowIndex))
    if (mark?.isFinished) void openLine(mark.start)
    else if (mark) {
      setFeedback(null)
      void store.completeAt(mark.end)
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
      if (view === 'note') textarea.current?.focus()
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
    hasSeenYear,
    onFinishLine: input.handleKeepLineClick,
    onOpenLine: (): void => {
      const field = textarea.current
      const mark = field && lineMarkAt(field.value, field.selectionEnd)
      if (mark) void openLine(mark.start)
    },
    detailsButton,
    onDetails: toggleDetails,
    yearButton,
    onYear: (): void => toggleYear(),
    feedback,
    onDismiss: (): void => setFeedback(null),
    onSelect: select,
    onUndo: undoLine,
    run,
  }
  const viewFeedback = feedbackOverNote(
    feedback,
    settings.liveEditorShowStatusBar,
  )
  const today = workspace.today
  const emberContext =
    today.scope === 'device'
      ? 'On this Mac'
      : today.stale || !online
        ? 'Account total · last confirmed'
        : undefined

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
      onLineSign={pressLineSign}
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
        settings.liveEditorShowStatusBar ? (
          <div className="shrink-0">
            {hasWritingStatus(view, viewFeedback, state) && (
              <NativeFooter {...statusProps} />
            )}
            <MoveToApplicationsLine api={api.place} store={store} main={main} />
          </div>
        ) : undefined
      }
      details={
        view === 'year' ? (
          <YourYear
            store={store}
            main={main}
            busy={state.busy}
            onUndo={undoLine}
            onFeedback={announce}
            onClose={toggleYear}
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
            onClose={showNote}
            onUndo={undoLine}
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
  )
}
