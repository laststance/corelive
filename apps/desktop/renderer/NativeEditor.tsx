import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import type {
  OfflineCompletion,
  OfflineEditorSnapshot,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { getCategoryPath } from '@corelive/live-editor/categoryHierarchy'
import { DEFAULT_THEME_PREFERENCE } from '@corelive/live-editor/themes'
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
import { SharedCategoryPicker } from './editor/SharedCategoryPicker'
import { SharedEditorSurface } from './editor/SharedEditorSurface'
import { TodayEmber } from './editor/TodayEmber'
import { useEditorTheme } from './editor/useEditorTheme'
import { useEditorWindowSettings } from './editor/useEditorWindowSettings'
import { NativeDetails } from './NativeDetails'
import {
  NativeFooter,
  NativeHeaderActions,
  NativeStatusActions,
  type ActionFeedback,
  type ActionOutcome,
} from './NativeFooter'
import { NativeStateScene } from './NativeStateScene'

type ReadySnapshot = Extract<OfflineEditorSnapshot, { phase: 'ready' }>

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
  useEffect(() => {
    void store.connect()
    return (): void => store.disconnect()
  }, [store])
  useEditorTheme(
    snapshot.main.phase === 'ready'
      ? snapshot.main.workspace.preferences.theme
      : DEFAULT_THEME_PREFERENCE,
  )
  if (snapshot.main.phase !== 'ready') {
    const id = `${snapshot.main.generation}-${snapshot.main.phase}`
    return (
      <NativeStateScene
        key={id}
        snapshot={snapshot.main}
        host={store.host}
        close={async () => api.window.close()}
      />
    )
  }
  return (
    <PreparedEditor
      key={snapshot.main.generation}
      api={api}
      store={store}
      state={snapshot}
      main={snapshot.main}
    />
  )
}

/** Adapts the shared editor surface to durable IPC and same-window repair navigation.
 * Keeping the textarea mounted under Details preserves scroll, selection, IME and live draft identity.
 * @example <PreparedEditor api={api} store={store} state={state} main={main} />
 */
function PreparedEditor({
  api,
  store,
  state,
  main,
}: {
  api: LiveEditorAPI
  store: DurableEditorStore
  state: DurableEditorSnapshot
  main: ReadySnapshot
}) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const detailsButton = useRef<HTMLButtonElement>(null)
  const [details, setDetails] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null)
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
    (message: string): void => setFeedback({ text: message, isProblem: true }),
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
    // Details owns its focus until the user returns to writing, and so does an open category form.
    const isInPopup = document.activeElement?.closest(
      '[role=dialog], [data-slot=popover-content]',
    )
    if (!details && !isInPopup) textarea.current?.focus({ preventScroll: true })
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
      setDetails(false)
      // Its dialog goes too, and with it the refusal that it showed.
      store.dismissRefusal()
    })
    textarea.current?.focus()
  })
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
  const input = useEditorInput({
    ref: textarea,
    value: state.text,
    isNotesOnly,
    onChange: (text, range) => store.edit(text, range),
    onKeep: (field) => {
      if (!state.exitPending) void store.completeAt(field.selectionStart)
    },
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
      if (
        await store.command({
          type: 'select',
          commandId: crypto.randomUUID(),
          categoryId,
        })
      ) {
        setDetails(false)
        requestAnimationFrame(() => textarea.current?.focus())
      }
    },
    [store],
  )

  const undo = async (completion: OfflineCompletion): Promise<void> => {
    const pressedButton = document.activeElement
    const noteId = await store.undo(completion.id)
    if (noteId === null) {
      // An earlier "Restored to …" beside the error would read as one result. A newer one stays.
      setFeedback((current) => (current === feedback ? null : current))
      return
    }
    // A category can get another name while the answer is on its way.
    const answered = store.getSnapshot().main
    const { categories, selectedCategoryId } =
      answered.phase === 'ready' ? answered.workspace : workspace
    const note = categories.find((entry) => entry.id === noteId)
    setFeedback({
      text: `Restored to ${note ? getCategoryPath(note, categories) : 'its category'}.`,
      ...(noteId !== selectedCategoryId ? { categoryId: noteId } : {}),
      undoneBy: pressedButton,
    })
  }
  const closeDetails = (): void => {
    setDetails(false)
    // Returning to the entry control preserves keyboard order; the hidden textarea never lost its caret.
    requestAnimationFrame(() =>
      (detailsButton.current ?? textarea.current)?.focus(),
    )
  }
  const run = async (
    operation: () => Promise<unknown>,
    outcome?: ActionOutcome,
  ): Promise<void> => {
    const failure =
      outcome?.failure ?? 'Could not complete that action. Please try again.'
    try {
      const result = await operation()
      if (outcome)
        setFeedback({
          text: result === false ? failure : outcome.success,
          ...(result !== false && outcome.durationMs !== undefined
            ? { expiresAt: Date.now() + outcome.durationMs }
            : {}),
        })
    } catch {
      setFeedback({ text: failure })
    }
  }
  const retrySave = async (): Promise<void> => {
    if (retrying) return
    setRetrying(true)
    try {
      await store.retry()
    } finally {
      setRetrying(false)
    }
  }
  const statusProps = {
    retrying,
    onRetry: retrySave,
    state,
    main,
    store,
    details,
    detailsButton,
    onDetails: (): void => (details ? closeDetails() : setDetails(true)),
    feedback,
    onDismiss: (): void => setFeedback(null),
    onSelect: select,
    onUndo: undo,
    run,
  }
  const today = workspace.today
  const emberContext =
    today.scope === 'device'
      ? 'On this Mac'
      : today.stale || !online
        ? 'Account total · last confirmed'
        : undefined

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
      windowSettings={windowSettings}
      textareaProps={input.textareaProps}
      // Keep mode ("Clear finished lines" off) leaves finished rows in place, struck through.
      strikeFinishedLines={!settings.liveEditorClearOnComplete}
      isNotesOnly={isNotesOnly}
      settings={settings}
      categoryCount={workspace.categories.length}
      categoryPicker={
        <SharedCategoryPicker
          categories={pickerCategories}
          activeCategoryId={workspace.selectedCategoryId}
          unlistedActiveCategoryName={selectedPlaceholderName}
          onCategoryValueChange={(value) => void select(value)}
          onCategoryCommand={async (command) => store.categoryCommand(command)}
        />
      }
      ember={
        !details && settings.showTodayEmber ? (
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
          <NativeFooter {...statusProps} />
        ) : undefined
      }
      details={
        details ? (
          <NativeDetails
            key={main.generation}
            store={store}
            main={main}
            busy={state.busy}
            actions={<NativeStatusActions {...statusProps} />}
            error={state.error}
            feedback={feedback}
            onDismiss={() => setFeedback(null)}
            onClose={closeDetails}
            onUndo={undo}
            onSelect={select}
            onFeedback={(text) => setFeedback({ text })}
          />
        ) : undefined
      }
      isCategoryListPending={false}
      isCategoryListError={false}
      isMounted
      isLiveEditorConfigReady
      activeCategoryId={workspace.selectedCategoryId}
      isNoteFieldDisabled={state.exitPending}
      handleKeepLineClick={input.handleKeepLineClick}
      closeWindow={() => void run(async () => api.window.close())}
    />
  )
}
