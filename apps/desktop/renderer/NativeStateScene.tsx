import type {
  OfflineEditorAPI,
  OfflineRecoveryPreview,
} from '@corelive/desktop-contract/offline-editor-api'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { toLocalDayKey } from '@corelive/live-editor/day'
import { formatCalendarDay } from '@corelive/live-editor/formatCalendarDay'
import { Button } from '@corelive/live-editor/ui/button'
import { StageLabel } from '@corelive/live-editor/ui/StageLabel'
import { X } from 'lucide-react'
import { useState } from 'react'

import { lineClock } from './clock'
import { DRAG_REGION_STYLE, NO_DRAG_REGION_STYLE } from './editor/dragRegion'
import { nameCategory } from './RepairDialog'
import { useLocalDay } from './year/useLocalDay'

/** Explains startup and preserved-file recovery.
 * The opening phase is a neutral loading state; recovery previews come from main's validated capability.
 * @example <NativeStateScene snapshot={snapshot} host={host} close={close} />
 */
export function NativeStateScene({
  snapshot,
  host,
  close,
  onRecovering = () => undefined,
}: {
  snapshot: Exclude<OfflineEditorSnapshot, { phase: 'ready' }>
  host: OfflineEditorAPI
  close: () => Promise<void>
  /** The recovery copy was chosen (true) or did not open (false). The note says it when this screen is gone. */
  onRecovering?: (isRecovering: boolean) => void
}) {
  const [preview, setPreview] = useState<OfflineRecoveryPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  /** The files were exported just now, so the message leads to them. */
  const [isExported, setIsExported] = useState(false)
  const run = async (
    operation: () => Promise<unknown>,
    success?: string,
  ): Promise<void> => {
    if (busy) return
    const pressed = document.activeElement
    setBusy(true)
    setMessage('')
    setIsExported(false)
    try {
      const result = await operation()
      if (success)
        setMessage(
          result === false
            ? 'The action was not completed. Your saved files are preserved.'
            : success,
        )
    } catch {
      setMessage(
        'Could not complete that action. Your saved files are preserved. Please try again.',
      )
    } finally {
      setBusy(false)
      // A button that is off for a moment loses the focus.
      requestAnimationFrame(() => {
        if (
          pressed instanceof HTMLElement &&
          pressed.isConnected &&
          document.activeElement === document.body
        )
          pressed.focus()
      })
    }
  }
  const title = stateCopy[snapshot.phase].title
  const isCopyEmpty =
    preview !== null &&
    preview.finishedLines.count === 0 &&
    preview.otherTextCount === 0 &&
    preview.notes.every(({ lineCount }) => lineCount === 0)
  return (
    <main
      className="flex h-dvh min-w-0 flex-col gap-4 overflow-y-auto px-6 py-1.5 font-sans text-sm"
      onKeyDown={(event) => {
        // Escape takes one step back, as in the views of LiveEditor.
        if (event.key !== 'Escape' || !preview || busy) return
        event.preventDefault()
        setPreview(null)
        requestAnimationFrame(() =>
          document.getElementById('state-title')?.focus(),
        )
      }}
    >
      <div
        className="-mr-4 flex items-center justify-between gap-2"
        style={DRAG_REGION_STYLE}
      >
        <span className="font-semibold">
          CoreLive <StageLabel />
        </span>
        <Button
          variant="ghost"
          size="icon"
          style={NO_DRAG_REGION_STYLE}
          aria-label="Close LiveEditor"
          title="Close LiveEditor"
          onClick={() => void run(close)}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <h1
        id="state-title"
        // A screen reader starts with what happened, and the Tab key with what can be done.
        ref={focusTitle}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        {title}
      </h1>
      <p>{stateCopy[snapshot.phase].description}</p>
      <div className="flex flex-wrap gap-2">
        {snapshot.phase === 'recovery' && snapshot.canRecover && (
          <Button
            // The next step has the filled button once the copy is on the screen.
            variant={preview ? 'outline' : 'default'}
            disabled={busy}
            onClick={() =>
              void run(async () =>
                setPreview(await host.previewRecovery(snapshot.generation)),
              )
            }
          >
            Preview recovery copy
          </Button>
        )}
        {snapshot.phase !== 'opening' && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              // When it works, this screen goes away before anyone reads the message.
              void run(
                async () => host.retry(),
                snapshot.phase === 'recovery' && snapshot.canRecover
                  ? 'Still could not open your writing. Your files are safe. The recovery copy can open instead.'
                  : 'Still could not open your writing. Your files are safe.',
              )
            }
          >
            Retry
          </Button>
        )}
        {snapshot.phase === 'recovery' && (
          <>
            <Button
              // An empty copy brings nothing back, so the files come first.
              variant={isCopyEmpty ? 'default' : 'outline'}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const isDone = await host.export(snapshot.generation)
                  setIsExported(isDone)
                  return isDone
                }, 'Files exported.')
              }
            >
              Export files
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void run(async () => host.showFiles())}
            >
              Show old files
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void run(async () => host.openDocumentation())}
            >
              Help
            </Button>
          </>
        )}
      </div>
      {preview && (
        <RecoveryPreview
          preview={preview}
          isEmpty={isCopyEmpty}
          busy={busy}
          host={host}
          generation={snapshot.generation}
          run={run}
          onRecovering={onRecovering}
          onCancel={() => setPreview(null)}
        />
      )}
      {message && (
        // A low window ends above the end of the page, so the result stays at its edge.
        <div className="sticky -bottom-1.5 -mx-6 flex items-center justify-between gap-2 border-t border-border bg-background px-6 py-2.5">
          <p role="status">{message}</p>
          {isExported && (
            <Button
              variant="ghost"
              size="sm"
              className="-my-1 -mr-2.5"
              onClick={() => void host.showFiles('export')}
            >
              Show in Finder
            </Button>
          )}
        </div>
      )}
    </main>
  )
}

/** Gives the title the focus when the screen opens; a stable function, so that React calls it only then.
 * @example <h1 ref={focusTitle} tabIndex={-1} />
 */
function focusTitle(title: HTMLElement | null): void {
  title?.focus({ preventScroll: true })
}

/** Brings the preview into sight and gives it the focus when it opens.
 * @example <section ref={showPreview} tabIndex={-1} />
 */
function showPreview(section: HTMLElement | null): void {
  section?.scrollIntoView({ block: 'start' })
  section?.focus({ preventScroll: true })
}

/** Shows the validated recovery copy and its file age before a deliberate restore.
 * @example <RecoveryPreview {...props} />
 */
function RecoveryPreview({
  preview,
  isEmpty,
  busy,
  host,
  generation,
  run,
  onRecovering,
  onCancel,
}: {
  preview: OfflineRecoveryPreview
  /** Nothing would come back with this copy. */
  isEmpty: boolean
  busy: boolean
  host: OfflineEditorAPI
  generation: number
  run: (operation: () => Promise<unknown>, success?: string) => Promise<void>
  onRecovering: (isRecovering: boolean) => void
  onCancel: () => void
}) {
  const { timezone } = useLocalDay()
  return (
    <section
      // It stands below the button that opened it, and a low window ends there.
      ref={showPreview}
      tabIndex={-1}
      aria-label="Recovery copy preview"
      className="space-y-3 border-t border-border pt-3 outline-none"
    >
      <p>
        Written on{' '}
        <time dateTime={new Date(preview.savedAt).toISOString()}>
          {formatCalendarDay(
            toLocalDayKey(new Date(preview.savedAt), timezone),
            'long',
          )}{' '}
          at {lineClock(timezone).format(preview.savedAt)}
        </time>
        . Newer changes may be missing.
      </p>
      <ul className="max-h-52 divide-y overflow-y-auto rounded-md border border-border px-3">
        {preview.notes.map(({ categoryId, lineCount, firstLines }) => (
          <li key={categoryId} className="space-y-0.5 py-3">
            <p className="flex justify-between gap-3 font-medium">
              <span className="wrap-anywhere">
                {nameCategory(preview.workspace.categories, categoryId)}
              </span>
              <span className="shrink-0 type-small text-muted-foreground">
                {lineCount === 0
                  ? 'Empty'
                  : `${lineCount} ${lineCount === 1 ? 'line' : 'lines'}`}
              </span>
            </p>
            {firstLines.map((line, index) => (
              <p key={index} className="truncate text-muted-foreground">
                {line}
              </p>
            ))}
          </li>
        ))}
        {preview.otherTextCount > 0 && (
          <li className="flex justify-between gap-3 py-3 font-medium">
            Other texts
            <span className="shrink-0 type-small text-muted-foreground">
              {preview.otherTextCount}
            </span>
          </li>
        )}
        <li className="space-y-0.5 py-3">
          <p className="flex justify-between gap-3 font-medium">
            Finished lines
            <span className="shrink-0 type-small text-muted-foreground">
              {preview.finishedLines.count}
            </span>
          </p>
          {preview.finishedLines.newest !== null && (
            <p className="truncate text-muted-foreground">
              Newest: {preview.finishedLines.newest}
            </p>
          )}
        </li>
      </ul>
      <p>
        {isEmpty
          ? 'This copy is empty. Export your files before you use it.'
          : 'This copy brings back these notes and finished lines. The files that did not open stay on this Mac.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant={isEmpty ? 'outline' : 'default'}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              // The notes can be open before the answer is here.
              onRecovering(true)
              const isOpen = await host.recover(generation).catch(() => false)
              if (!isOpen) onRecovering(false)
              return isOpen
            }, 'Your recovery copy is open.')
          }
        >
          Use this copy
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => onCancel()}>
          Cancel
        </Button>
      </div>
    </section>
  )
}

const stateCopy = {
  opening: {
    title: 'Opening your writing…',
    description: 'It is saved on this Mac.',
  },
  recovery: {
    title: 'Your writing needs recovery',
    description:
      'CoreLive could not open the file with your notes. Nothing was deleted or changed. Look at the recovery copy, or export your files first.',
  },
} as const
