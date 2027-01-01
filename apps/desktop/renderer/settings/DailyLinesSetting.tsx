import {
  DAILY_LINE_MAX_LENGTH,
  DAILY_LINES_MAX,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { createCategoryHierarchy } from '@corelive/live-editor/categoryHierarchy'
import { uniqueTaskLines } from '@corelive/live-editor/checkbox-lines'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { useCallback, useId, useRef, useState } from 'react'
import { z } from 'zod'

import { categoryRefusalCopy } from '../editor/categoryCopy'
import { SelectField } from '../SelectField'

import { describeUnsaved } from './describeUnsaved'
import { useStayAtEscape } from './hooks/useStayAtEscape'
import { useSettingsSectionSelected } from './SettingsNavigation'
import { useSettings } from './SettingsProvider'

const STORAGE_KEY = 'corelive-daily-lines'
/** What the writer changed; null fields still follow the saved list. A list belongs to the Mac, like the notes do. */
const EditedSchema = z.object({
  text: z.string().nullable(),
  categoryId: z.string().nullable(),
})
type Edited = z.infer<typeof EditedSchema>
const UNCHANGED: Edited = { text: null, categoryId: null }

/** What stands beside the buttons. */
type Message =
  { kind: 'saved' | 'off' | 'waits' } | { kind: 'refused'; text: string }

/** Keeps a list that waits for Save, so that a restart for an update or a quit does not lose it.
 * @example keepEdited(UNCHANGED) // after Save
 */
function keepEdited(edited: Edited): void {
  try {
    if (edited === UNCHANGED) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(edited))
  } catch {
    // Without it the list lasts as long as the window.
  }
}

/** Reads the list that waited for Save when CoreLive ended.
 * @example useState(readEdited)
 */
function readEdited(): Edited {
  try {
    return EditedSchema.parse(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'),
    )
  } catch {
    return UNCHANGED
  }
}

/**
 * The list of lines CoreLive puts into a note once a day.
 *
 * Rendered in the Daily lines section of {@link ElectronSettingsPage}. Saving sends one worker
 * command, which also brings today's note up to date. An empty list turns the feature off.
 *
 * It waits for Save like the form of a category: saving writes into the note, and a half typed line must not get there.
 * Cancel brings the saved list back.
 *
 * @param onChanged - Gets whether changes wait for Save, for the mark in the list of sections.
 * @example <DailyLinesSetting onChanged={setIsChanged} />
 */
export function DailyLinesSetting({
  onChanged,
}: {
  onChanged?: (isChanged: boolean) => void
}) {
  const { snapshot, sendCategoryCommand } = useSettings()
  const formId = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const [edited, setEdited] = useState(readEdited)
  const [message, setMessage] = useState<Message | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const isSelected = useSettingsSectionSelected('Daily lines')
  const isReady = snapshot.phase === 'ready'
  const saved = isReady ? snapshot.dailyLines : { categoryId: null, lines: [] }
  const savedText = saved.lines.join('\n')
  // The mark in the list of sections also counts for a list from before the restart.
  useCycleEffect(() => {
    if (isReady && edited.text !== null) onChanged?.(edited.text !== savedText)
    // Later changes say so themselves.
  }, [isReady])

  const live = (isReady ? snapshot.categories : []).filter(
    (category) => !category.removed && !category.historical,
  )
  const { ordered, paths } = createCategoryHierarchy(live)
  /** The id when the category is still there: it can be deleted while the form is open. */
  const ifLive = (id: string | null | undefined): string | undefined =>
    live.find((category) => category.id === id)?.id
  const savedCategoryId =
    ifLive(saved.categoryId) ??
    live.find((category) => category.isDefault)?.id ??
    ''
  const text = edited.text ?? savedText
  const categoryId = ifLive(edited.categoryId) ?? savedCategoryId
  const isChanged = text !== savedText || categoryId !== savedCategoryId
  const explain = useCallback(() => setMessage({ kind: 'waits' }), [])
  // Escape would put the window away, and the lines would look saved.
  useStayAtEscape(isReady && isSelected && isChanged, explain)
  // The note does not exist yet, so there is nothing to add lines to.
  if (!isReady) return null

  /** Takes over what the writer changed, and says whether it still differs from what is saved.
   * @example edit({ text: 'Take the vitamins' })
   */
  const edit = (change: Partial<Edited>): void => {
    const next = { text, categoryId, ...change }
    const isDifferent =
      next.text !== savedText || next.categoryId !== savedCategoryId
    setMessage(null)
    setEdited((current) => ({ ...current, ...change }))
    // Only words can be lost. A category is chosen again in a moment.
    keepEdited(next.text === savedText ? UNCHANGED : { ...edited, ...change })
    onChanged?.(isDifferent)
  }

  const save = async (): Promise<void> => {
    const lines = uniqueTaskLines(
      text
        .split('\n')
        // The spaces before a line belong to it, like in an indented list.
        .map((line) => line.trimEnd())
        .filter((line) => line !== ''),
    )
    const tooLong = lines.find((line) => line.length > DAILY_LINE_MAX_LENGTH)
    if (tooLong !== undefined || lines.length > DAILY_LINES_MAX) {
      setMessage({
        kind: 'refused',
        text:
          tooLong !== undefined
            ? `The line “${tooLong.trimStart().slice(0, 24)}…” has ${tooLong.length} characters. Use up to ${DAILY_LINE_MAX_LENGTH}.`
            : `Use up to ${DAILY_LINES_MAX} lines of up to ${DAILY_LINE_MAX_LENGTH} characters.`,
      })
      return
    }
    setIsSaving(true)
    setMessage(null)
    try {
      const outcome = await sendCategoryCommand({
        type: 'dailyLinesSet',
        commandId: crypto.randomUUID(),
        categoryId,
        lines,
      })
      if (!outcome.ok) {
        // The typed list stays, so the writer can try again.
        setMessage({
          kind: 'refused',
          text: categoryRefusalCopy(outcome.reason, ''),
        })
        return
      }
      // Without the saved list to follow, the form keeps what was typed.
      if (!outcome.isUnread) setEdited(UNCHANGED)
      keepEdited(UNCHANGED)
      setMessage({ kind: lines.length === 0 ? 'off' : 'saved' })
      // Save is off now, so the focus goes back to the lines when they are writable again.
      requestAnimationFrame(() => field.current?.focus())
      onChanged?.(false)
    } finally {
      setIsSaving(false)
    }
  }

  const cancel = (): void => {
    setEdited(UNCHANGED)
    keepEdited(UNCHANGED)
    setMessage(null)
    onChanged?.(false)
    field.current?.focus()
  }

  /** Writes the sentence beside the buttons. It names the category that the list above it shows, because the one
   * of the last save can be renamed or deleted since.
   * @example describe({ kind: 'off' }) // => 'Saved. Daily lines are off.'
   */
  const describe = (said: Message | null): string | undefined => {
    switch (said?.kind) {
      case 'refused':
        return said.text
      case 'off':
        return 'Saved. Daily lines are off.'
      case 'waits':
        return describeUnsaved('Save')
      case 'saved':
        return `Saved. Your lines go to ${paths.get(categoryId) ?? 'your note'}.`
      case undefined:
        // The other settings are saved at once, so this one has to say that it waits.
        return isChanged ? 'Not saved yet.' : undefined
    }
  }

  return (
    <form
      className="space-y-3"
      aria-label="Daily lines"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <p
        id={`${formId}-hint`}
        className="type-small leading-5 text-muted-foreground"
      >
        CoreLive adds these lines to a note once a day, from the moment you save
        them. Write one line per row. A line that is still open is not added
        twice. An empty list turns this off.
      </p>
      <textarea
        ref={field}
        aria-label="Daily lines"
        aria-describedby={`${formId}-hint`}
        rows={4}
        value={text}
        // Saving resets the form to the saved list, so nothing may be typed meanwhile.
        disabled={isSaving}
        placeholder={'Take the vitamins\nPlan the day'}
        spellCheck={false}
        onChange={(event) => edit({ text: event.target.value })}
        className="block w-full resize-y rounded-md border border-control-border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground"
      />
      {/* The list has a row of its own: a category shows with its parent, which needs the width. */}
      <div className="space-y-1">
        <label htmlFor={`${formId}-category`} className="block text-sm">
          Add to
        </label>
        <SelectField
          id={`${formId}-category`}
          value={categoryId}
          disabled={isSaving}
          onChange={(event) => edit({ categoryId: event.target.value })}
        >
          {ordered.map((category) => (
            <option key={category.id} value={category.id}>
              {paths.get(category.id)}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={!isChanged || isSaving}>
          Save
        </Button>
        {isChanged && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isSaving}
            onClick={cancel}
          >
            Cancel
          </Button>
        )}
        <p
          role={message?.kind === 'refused' ? 'alert' : 'status'}
          className={
            message?.kind === 'refused'
              ? 'type-small text-destructive'
              : 'type-small text-muted-foreground'
          }
        >
          {describe(message)}
        </p>
      </div>
    </form>
  )
}
