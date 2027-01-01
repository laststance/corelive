import { validateCategoryAction } from '@corelive/desktop-contract/category-validator'
import type {
  LocalCategory,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { useCallback, useRef, useState } from 'react'

import {
  categoryRefusalCopy,
  type CategoryCommandOutcome,
} from '../editor/categoryCopy'
import {
  CategoryManagementPanel,
  type CategoryPanelMode,
} from '../editor/CategoryManagementPanel'
import { ColorDot } from '../editor/ColorDot'

import { describeUnsaved } from './describeUnsaved'
import { useStayAtEscape } from './hooks/useStayAtEscape'
import { useSettingsSectionSelected } from './SettingsNavigation'
import { useSettings } from './SettingsProvider'

type DeleteCommand = Extract<WorkspaceCommand, { type: 'categoryDelete' }>

/** What the last press did. One notice stands below the list at a time. */
type Notice =
  /** The category is still in the workspace. {@link OfflineCategoryManagement} deletes it when this notice goes away. */
  | {
      kind: 'deleted'
      text: string
      command: DeleteCommand
      name: string
      /** The workspace deletes it right now, so there is no way back any more. */
      isFinal?: true
    }
  | { kind: 'made'; categoryId: string }
  | { kind: 'failed'; text: string }

/** Says what happens to everything that a category holds.
 * @example describeDeletion(home, work, categories, false) // => '“Home” was deleted. Its note and finished lines go to Work.'
 */
function describeDeletion(
  { id, name }: LocalCategory,
  destination: LocalCategory,
  categories: readonly LocalCategory[],
  hasDailyLines: boolean,
): string {
  return [
    `“${name}” was deleted.`,
    `Its note and finished lines go to ${destination.name}.`,
    categories.some(({ parentId }) => parentId === id) &&
      'Its subcategories go to the top level.',
    hasDailyLines && `Daily lines go to ${destination.name} too.`,
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * Category management inside Settings, working fully offline (D4, DA8).
 *
 * Lists the device workspace's live categories, with children indented under their parent, and
 * reuses the editor's {@link CategoryManagementPanel} so create / rename / recolor / move / delete
 * share one form and one set of inline refusal messages. Every change is a worker command
 * sent through {@link SettingsProvider}; sync to the dashboard happens later, quietly.
 *
 * A form with a change in it stays until Save or Cancel. A deleted category leaves the list at once, and
 * the workspace only when its notice goes away: with the next change, another section, or the window. Until
 * then Undo has nothing to put together again, and no other Mac has heard of it.
 *
 * Rendered by {@link ElectronSettingsPage} in the Categories section.
 * @param onChanged - Gets whether a form waits for Save, for the mark in the list of sections.
 * @example <OfflineCategoryManagement onChanged={setIsChanged} />
 */
export function OfflineCategoryManagement({
  onChanged,
}: {
  onChanged?: (isChanged: boolean) => void
}) {
  const { api, snapshot, sendCategoryCommand } = useSettings()
  const isSelected = useSettingsSectionSelected('Categories')
  const [mode, setMode] = useState<CategoryPanelMode | null>(null)
  const [isChanged, setIsChanged] = useState(false)
  /** Somebody pressed another category while the form still has a change. */
  const [isBlocked, setIsBlocked] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  /** The same notice for an effect or a command that runs later than the press. */
  const pending = useRef<Extract<Notice, { kind: 'deleted' }> | null>(null)
  const page = useRef<HTMLDivElement>(null)
  /** The new category of a create command that was sent. */
  const madeId = useRef<string | null>(null)

  const say = (next: Notice | null): void => {
    pending.current = next?.kind === 'deleted' ? next : null
    setNotice(next)
  }
  /** Deletes the category of the notice for good, when nobody can press Undo any more.
   * @returns False when the workspace refused it. The category is back in the list then, with the reason.
   * @example await settleDeletion()
   */
  const settleDeletion = async (): Promise<boolean> => {
    if (!pending.current) return true
    const deletion = { ...pending.current, isFinal: true as const }
    // A second reason to delete it can come before the answer.
    pending.current = null
    setNotice(deletion)
    const outcome = await sendCategoryCommand(deletion.command)
    // Another Mac or an agent can have deleted it meanwhile.
    const isGone = outcome.ok || outcome.reason === 'not-found'
    say(
      isGone
        ? null
        : {
            kind: 'failed',
            text: `“${deletion.name}” was not deleted. ${categoryRefusalCopy(outcome.reason, deletion.name, outcome.detail)}`,
          },
    )
    return isGone
  }
  useCycleEffect(() => {
    if (isSelected) return
    void settleDeletion()
    // An old result would be news again on the way back.
    setNotice((current) => (current?.kind === 'made' ? null : current))
  }, [isSelected])
  useCycleEffect(() => api.onHidden(() => void settleDeletion()), [api])
  const explain = useCallback(() => setIsBlocked(true), [])
  useStayAtEscape(isSelected && isChanged, explain)

  if (snapshot.phase !== 'ready')
    return (
      <p className="type-small leading-5 text-muted-foreground" role="status">
        Categories are available once LiveEditor has opened.
      </p>
    )
  const live = snapshot.categories.filter(
    (category) => !category.removed && !category.historical,
  )
  const deletedId =
    notice?.kind === 'deleted' ? notice.command.categoryId : null
  // The list after the deletion, as the workspace will have it.
  const categories = live
    .filter(({ id }) => id !== deletedId)
    .map((category) =>
      category.parentId === deletedId
        ? { ...category, parentId: null }
        : category,
    )
  const rows = categories
    .filter(({ parentId }) => parentId === null)
    .flatMap((root) => [
      { category: root, depth: 0 },
      ...categories
        .filter(({ parentId }) => parentId === root.id)
        .map((child) => ({ category: child, depth: 1 })),
    ])

  /** Sends what the form wants, except a deletion, which waits as a notice.
   * @example <CategoryManagementPanel onCommand={change} />
   */
  const change = async (
    command: WorkspaceCommand,
  ): Promise<CategoryCommandOutcome> => {
    if (command.type === 'categoryDelete') {
      const { categoryId: id, destinationId } = command
      // The form shows the reason now. The workspace would find it when nobody looks.
      const verdict = validateCategoryAction(categories, {
        type: 'delete',
        id,
        destinationId,
      })
      const target = categories.find((category) => category.id === id)
      const destination = categories.find(
        (category) => category.id === destinationId,
      )
      if (!verdict.ok || !target || !destination)
        return {
          ok: false,
          reason: verdict.ok ? 'not-found' : verdict.reason,
          ...(verdict.ok || !verdict.childName
            ? {}
            : { detail: verdict.childName }),
        }
      if (!(await settleDeletion()))
        return { ok: false, reason: 'storage-failed' }
      const { lines, categoryId: dailyId } = snapshot.dailyLines
      say({
        kind: 'deleted',
        command,
        name: target.name,
        text: describeDeletion(
          target,
          destination,
          categories,
          lines.length > 0 && dailyId === id,
        ),
      })
      return { ok: true }
    }
    if (await settleDeletion()) say(null)
    if (command.type !== 'categoryCreate') return sendCategoryCommand(command)
    madeId.current = command.categoryId
    // The note that somebody has open in LiveEditor stays there.
    return sendCategoryCommand({ ...command, isInBackground: true })
  }

  const close = (): void => {
    const editedId = mode?.kind === 'edit' ? mode.categoryId : null
    setMode(null)
    setIsChanged(false)
    setIsBlocked(false)
    onChanged?.(false)
    // The form goes away with its button. What comes next is in the notice, or else where the form was opened.
    requestAnimationFrame(() =>
      (
        page.current?.querySelector<HTMLElement>('[data-notice] button') ??
        page.current?.querySelector<HTMLElement>(
          `[data-edit="${editedId ?? 'new'}"]`,
        )
      )?.focus(),
    )
  }
  const open = (next: CategoryPanelMode): void => {
    if (isChanged) {
      setIsBlocked(true)
      page.current
        ?.querySelector<HTMLElement>('form :is(input, select)')
        ?.focus()
      return
    }
    // A deleted category can still come back. Every other notice is about the press before.
    if (!pending.current) say(null)
    setMode(next)
  }
  const openInLiveEditor = async (categoryId: string): Promise<void> => {
    const outcome = await sendCategoryCommand({
      type: 'select',
      commandId: crypto.randomUUID(),
      categoryId,
      requireActiveCategory: true,
    })
    if (outcome.ok) await api.liveEditor.show()
    else
      say({ kind: 'failed', text: 'LiveEditor could not open this category.' })
  }

  // One key per edited category (and one for create) remounts the form, so switching rows never keeps a stale draft.
  const panelKey = mode?.kind === 'edit' ? mode.categoryId : 'create'
  const form = mode && (
    <div
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        // A form with a change stays, see {@link useStayAtEscape}.
        if (isChanged) return
        // It cancels the form, as in the menu of LiveEditor. Only the next one puts the window away.
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <CategoryManagementPanel
        key={panelKey}
        mode={mode}
        categories={categories}
        onCommand={change}
        onDone={close}
        onSaved={() => {
          if (mode.kind === 'create' && madeId.current)
            say({ kind: 'made', categoryId: madeId.current })
          close()
        }}
        onChanged={(next) => {
          setIsChanged(next)
          if (!next) setIsBlocked(false)
          onChanged?.(next)
        }}
      />
    </div>
  )
  const made =
    notice?.kind === 'made' &&
    categories.find(({ id }) => id === notice.categoryId)
  return (
    <div ref={page} className="space-y-3">
      <ul aria-label="Categories" className="divide-y">
        {rows.map(({ category, depth }) => (
          <li
            key={category.id}
            className="py-1"
            style={{ paddingInlineStart: depth * 16 }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <ColorDot color={category.color} />
                <span className="truncate" title={category.name}>
                  {category.name}
                </span>
                <span className="sr-only">{category.color}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                data-edit={category.id}
                aria-label={`Edit ${category.name}`}
                onClick={() => open({ kind: 'edit', categoryId: category.id })}
              >
                Edit
              </Button>
            </div>
            {/* The form stands at the category it changes, also in a long list. */}
            {mode?.kind === 'edit' && mode.categoryId === category.id && (
              <div className="-mx-3 pt-2 pb-3">{form}</div>
            )}
          </li>
        ))}
      </ul>
      {mode?.kind === 'create' ? (
        // The form has the space of a menu around it. Here it starts where the list does.
        <div className="-mx-3">{form}</div>
      ) : (
        <Button
          variant="outline"
          data-edit="new"
          onClick={() => open({ kind: 'create', initialName: '' })}
        >
          New category
        </Button>
      )}
      {/* At the edge of the window, because the category can have been anywhere in a long list. */}
      <div
        role="status"
        data-notice
        className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t bg-background px-4 py-3 type-small leading-5 empty:border-0 empty:p-0 min-[520px]:-mx-6 min-[520px]:px-6"
      >
        {isBlocked && (
          <span className="basis-full">
            {describeUnsaved(mode?.kind === 'create' ? 'Create' : 'Save')}
          </span>
        )}
        {made && (
          <>
            <span>“{made.name}” is there.</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void openInLiveEditor(made.id)}
            >
              Open it
            </Button>
          </>
        )}
        {notice?.kind === 'deleted' && (
          <>
            <span className="min-w-0 flex-1 basis-60">{notice.text}</span>
            {!notice.isFinal && (
              <Button variant="outline" size="sm" onClick={() => say(null)}>
                Undo
              </Button>
            )}
          </>
        )}
        {notice?.kind === 'failed' && (
          <span className="text-destructive">{notice.text}</span>
        )}
      </div>
    </div>
  )
}
