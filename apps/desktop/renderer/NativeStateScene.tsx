import type {
  OfflineEditorAPI,
  OfflineRecoveryPreview,
} from '@corelive/desktop-contract/offline-editor-api'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { Button } from '@corelive/live-editor/ui/button'
import { useState } from 'react'

/** Explains startup and preserved-file recovery.
 * The opening phase is a neutral loading state; recovery previews come from main's validated capability.
 * @example <NativeStateScene snapshot={snapshot} host={host} close={close} />
 */
export function NativeStateScene({
  snapshot,
  host,
  close,
}: {
  snapshot: Exclude<OfflineEditorSnapshot, { phase: 'ready' }>
  host: OfflineEditorAPI
  close: () => Promise<void>
}) {
  const [preview, setPreview] = useState<OfflineRecoveryPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const run = async (
    operation: () => Promise<unknown>,
    success?: string,
  ): Promise<void> => {
    if (busy) return
    setBusy(true)
    setMessage('')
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
    }
  }
  const title = stateCopy[snapshot.phase].title
  return (
    <main className="flex h-dvh min-w-0 flex-col gap-4 overflow-y-auto px-5 py-3 font-sans text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">CoreLive</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Close LiveEditor"
          onClick={() => void run(close)}
        >
          Close
        </Button>
      </div>
      <h1 className="text-lg font-semibold">{title}</h1>
      <p>{stateCopy[snapshot.phase].description}</p>
      <div className="flex flex-wrap gap-2">
        {snapshot.phase !== 'opening' && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              // When it works, this screen goes away before anyone reads the message.
              void run(
                async () => host.retry(),
                'Still could not open your writing. Your files are safe.',
              )
            }
          >
            Retry
          </Button>
        )}
        {snapshot.phase === 'recovery' && (
          <>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(
                  async () => host.export(snapshot.generation),
                  'Writing exported.',
                )
              }
            >
              Export files
            </Button>
            {snapshot.canRecover && (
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
          </>
        )}
      </div>
      {preview && (
        <RecoveryPreview
          preview={preview}
          busy={busy}
          host={host}
          generation={snapshot.generation}
          run={run}
          onCancel={() => setPreview(null)}
        />
      )}
      {message && <p role="status">{message}</p>}
    </main>
  )
}

/** Shows the validated recovery copy and its file age before a deliberate restore.
 * @example <RecoveryPreview {...props} />
 */
function RecoveryPreview({
  preview,
  busy,
  host,
  generation,
  run,
  onCancel,
}: {
  preview: OfflineRecoveryPreview
  busy: boolean
  host: OfflineEditorAPI
  generation: number
  run: (operation: () => Promise<unknown>, success?: string) => Promise<void>
  onCancel: () => void
}) {
  const categories = preview.workspace.categories.filter(
    (category) => !category.removed,
  )
  return (
    <section
      aria-label="Recovery copy preview"
      className="space-y-3 border-t border-border pt-3"
    >
      <p>
        Written on{' '}
        <time dateTime={new Date(preview.savedAt).toISOString()}>
          {new Date(preview.savedAt).toLocaleString('en-US', {
            dateStyle: 'long',
            timeStyle: 'short',
            hourCycle: 'h23',
          })}
        </time>
        .{' '}
        {categories.length > 1 &&
          `It holds the notes of ${categories.length} categories: ${categories.map(({ name }) => name).join(', ')}.`}
      </p>
      <h2 className="font-medium">
        {
          categories.find(
            (category) => category.id === preview.workspace.selectedCategoryId,
          )?.name
        }
      </h2>
      <pre className="wrap-anywhere max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-border p-3 font-sans leading-5">
        {preview.workspace.draft.rows.map((row) => row.text).join('\n') ||
          'No writing in this category.'}
      </pre>
      <p>
        {categories.length > 1 && 'This copy brings back all categories. '}
        Newer changes may be missing. The files that did not open stay on this
        Mac.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy}
          onClick={() =>
            void run(
              async () => host.recover(generation),
              'Recovery copy restored.',
            )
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
