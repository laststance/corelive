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
import { Button } from '@corelive/live-editor/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@corelive/live-editor/ui/dialog'
import { useState } from 'react'

import { lineClock } from './clock'
import type { DurableEditorStore } from './editor/DurableEditorStore'
import { lineName } from './lineName'
import type { NextAfterResult } from './NativeFooter'
import { SelectField } from './SelectField'

type ReadySnapshot = Extract<OfflineEditorSnapshot, { phase: 'ready' }>
export type RecoveryCopy = OfflineWorkspace['recoveryCopies'][number]
/** What {@link RepairDialog} asks about, with what it is about. */
export type Repair =
  | { kind: 'category'; source: LocalCategory }
  | { kind: 'time' | 'conflict'; completion: OfflineCompletion }
  | {
      kind: 'move'
      completion: Pick<OfflineCompletion, 'id' | 'title' | 'categoryId'>
      /** The dashboard refused the category it had, so the one it is in now can be chosen too. */
      isRefused?: true
    }
  | { kind: 'recovery'; copy: RecoveryCopy }
/** Writes a moment as "December 31, 2026, 21:33".
 * @param timezone - The zone that was recorded with the line. It is named when this Mac has another one.
 * @example completionTime(Date.UTC(2026, 11, 31, 12, 33), 'Asia/Tokyo') // => 'December 31, 2026, 21:33'
 */
export function completionTime(timestamp: number, timezone?: string): string {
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
export function nameCategory(categories: LocalCategory[], id: string): string {
  const category = categories.find((entry) => entry.id === id)
  return category ? getCategoryPath(category, categories) : 'a deleted category'
}

/** Confirms category, time or version changes before invoking one durable command; alternate writing remains preserved.
 * @example <RepairDialog repair={repair} main={main} store={store} onClose={close} onFeedback={announce} />
 */
export function RepairDialog({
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
  onFeedback: (text: string, next?: NextAfterResult) => void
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
      // A category that nobody chose would take the line with one careless press, unless it is the only one.
      (repair.kind === 'move' && destinations.length > 1
        ? ''
        : (destinations[0]?.id ?? '')),
  )
  // A category that was chosen can be deleted meanwhile. Only the writer chooses another one.
  const shownDestination =
    destinations.find((category) => category.id === destination)?.id ?? ''
  /** The time that the field starts with. A field knows minutes only, and an hour can come twice in a year. */
  const [original] = useState(() => {
    if (repair.kind !== 'time') return { at: 0, text: '' }
    const at = Math.min(repair.completion.completedAt, Date.now())
    const offset = new Date(at).getTimezoneOffset() * 60000
    return { at, text: new Date(at - offset).toISOString().slice(0, 16) }
  })
  const [time, setTime] = useState(original.text)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  /** Whether the writing itself is not saved; a plain refusal puts nothing at risk. */
  const [isUnsaved, setIsUnsaved] = useState(false)
  const submit = async (choice?: 'server' | 'local'): Promise<void> => {
    if (pending) return
    // A time that nobody changed is sent as it was recorded.
    const completedAt =
      time === original.text ? original.at : new Date(time).getTime()
    const command = repairCommand(repair, shownDestination, completedAt, choice)
    if (!command) {
      setError('Choose a valid date and time that is not in the future.')
      return
    }
    setPending(true)
    setError('')
    setIsUnsaved(false)
    try {
      if (await store.command(command)) {
        const result =
          repair.kind === 'move'
            ? `${lineName(repair.completion.title)} is in ${nameCategory(main.workspace.categories, shownDestination)} now.`
            : 'Change saved on this Mac.'
        onFeedback(
          main.sync.state === 'local-only'
            ? result
            : `${result} CoreLive Dashboard gets it with the next sync.`,
          moveBack(
            repair,
            shownDestination,
            main.workspace.categories,
            store,
            onFeedback,
          ),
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

/** Prepares the way back for a line that gets another category.
 * @param destination - Where this move puts it. Main takes back nothing when the line has moved on since.
 * @returns "Undo move" for the result, or nothing when its old category is no place to go back to.
 * @example onFeedback('“Fix the bike light” is in Work now.', moveBack(repair, workId, categories, store, onFeedback))
 */
function moveBack(
  repair: Repair,
  destination: string,
  categories: LocalCategory[],
  store: DurableEditorStore,
  onFeedback: (text: string) => void,
): NextAfterResult {
  if (repair.kind !== 'move') return {}
  const { id, title, categoryId } = repair.completion
  const isOpen = categories.some(
    (category) =>
      category.id === categoryId && !category.removed && !category.historical,
  )
  if (!isOpen) return {}
  const onUndo = (): void =>
    void store
      .command({
        type: 'moveCompletion',
        commandId: crypto.randomUUID(),
        completionId: id,
        categoryId,
        expectedCategoryId: destination,
      })
      .then((isBack) => {
        const { main } = store.getSnapshot()
        // It can have another name since.
        const named =
          main.phase === 'ready' ? main.workspace.categories : categories
        if (isBack)
          onFeedback(
            `${lineName(title)} is back in ${nameCategory(named, categoryId)}.`,
          )
        // Another reason, such as a full disk, is told by the writing itself.
        else if (store.getSnapshot().save !== 'failed') {
          store.dismissRefusal()
          onFeedback(
            `${lineName(title)} has changed since, so it stays where it is.`,
          )
        }
      })
  return { onUndo, undoes: 'move' }
}

/** Converts confirmed inputs into a typed command, rejecting invalid times before IPC.
 * @example const command = repairCommand(repair, destination, Date.now(), choice)
 */
function repairCommand(
  repair: Repair,
  destination: string,
  completedAt: number,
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
            <SelectField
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
            </SelectField>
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
            Finished at first:{' '}
            {completionTime(
              repair.completion.originalCompletedAt,
              repair.completion.timezone,
            )}
          </p>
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
                {repair.completion.remote.cancelled ? ' · Open again' : ''}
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
          <Button disabled={pending} onClick={() => void submit('server')}>
            Keep the Dashboard version
          </Button>
          <Button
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
          disabled={
            pending ||
            ((repair.kind === 'category' ||
              repair.kind === 'recovery' ||
              repair.kind === 'move') &&
              !destination)
          }
          onClick={() => void submit()}
        >
          {/* The button says what it does. */}
          {pending
            ? 'Saving…'
            : repair.kind === 'time'
              ? 'Save time'
              : repair.kind === 'move'
                ? 'Move'
                : repair.kind === 'recovery'
                  ? 'Restore writing'
                  : 'Move writing'}
        </Button>
      )}
      <Button variant="outline" disabled={pending} onClick={onClose}>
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
        ? `This moves the writing of ${categoryName(repair.source.id)} to the end of another note. What is in that note stays.`
        : repair.kind === 'time'
          ? 'Say when you finished the line. The first time stays in its record.'
          : repair.kind === 'recovery'
            ? 'This adds the copy to the end of a note. What is in the note stays.'
            : repair.kind === 'move'
              ? `${repair.isRefused ? 'Choose the category for' : 'Move'} “${repair.completion.title}”${repair.isRefused ? '' : ' to another category'}. Its time and your notes stay as they are.`
              : 'Choose the version to keep. The other text stays under “Recovery copies”.'}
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
