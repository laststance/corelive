import {
  DAILY_LINE_MAX_LENGTH,
  DAILY_LINES_MAX,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { createCategoryHierarchy } from '@corelive/live-editor/categoryHierarchy'
import { uniqueTaskLines } from '@corelive/live-editor/checkbox-lines'
import { Button } from '@corelive/live-editor/ui/button'
import { useId, useState } from 'react'

import { categoryRefusalCopy } from '../editor/categoryCopy'

import { useSettings } from './SettingsProvider'

/**
 * The list of lines CoreLive puts into a note once a day.
 *
 * Rendered in the LiveEditor section of {@link ElectronSettingsPage}. Saving sends one worker
 * command, which also brings today's note up to date. An empty list turns the feature off.
 *
 * @example <DailyLinesSetting />
 */
export function DailyLinesSetting() {
  const { snapshot, sendCategoryCommand } = useSettings()
  const formId = useId()
  /** What the writer changed; null fields still follow the saved list. */
  const [edited, setEdited] = useState<{
    text: string | null
    categoryId: string | null
  }>({ text: null, categoryId: null })
  const [message, setMessage] = useState<{
    kind: 'saved' | 'refused'
    text: string
  } | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // The note does not exist yet, so there is nothing to add lines to.
  if (snapshot.phase !== 'ready') return null

  const live = snapshot.categories.filter(
    (category) => !category.removed && !category.historical,
  )
  const { ordered, paths } = createCategoryHierarchy(live)
  const saved = snapshot.dailyLines
  const savedText = saved.lines.join('\n')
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

  const save = async (): Promise<void> => {
    const lines = uniqueTaskLines(
      text
        .split('\n')
        // The spaces before a line belong to it, like in an indented list.
        .map((line) => line.trimEnd())
        .filter((line) => line !== ''),
    )
    if (
      lines.length > DAILY_LINES_MAX ||
      lines.some((line) => line.length > DAILY_LINE_MAX_LENGTH)
    ) {
      setMessage({
        kind: 'refused',
        text: `Use up to ${DAILY_LINES_MAX} lines of up to ${DAILY_LINE_MAX_LENGTH} characters.`,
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
      if (!outcome.isUnread) setEdited({ text: null, categoryId: null })
      setMessage({ kind: 'saved', text: 'Saved.' })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form
      className="space-y-3"
      aria-labelledby={`${formId}-title`}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <div className="space-y-1">
        <h3 id={`${formId}-title`} className="settings-label">
          Daily lines
        </h3>
        <p
          id={`${formId}-hint`}
          className="type-small leading-5 text-muted-foreground"
        >
          One per row. CoreLive adds them to the note once a day. Lines that are
          still open are not added twice.
        </p>
      </div>
      <textarea
        aria-labelledby={`${formId}-title`}
        aria-describedby={`${formId}-hint`}
        rows={4}
        value={text}
        // Saving resets the form to the saved list, so nothing may be typed meanwhile.
        disabled={isSaving}
        spellCheck={false}
        onChange={(event) => {
          setMessage(null)
          setEdited((current) => ({ ...current, text: event.target.value }))
        }}
        className="border-control-border block w-full resize-y rounded-md border bg-background px-3 py-2 text-sm"
      />
      {/* The list has a row of its own: a category shows with its parent, which needs the width. */}
      <div className="space-y-1">
        <label htmlFor={`${formId}-category`} className="block text-sm">
          Add to
        </label>
        <select
          id={`${formId}-category`}
          value={categoryId}
          disabled={isSaving}
          onChange={(event) => {
            setMessage(null)
            setEdited((current) => ({
              ...current,
              categoryId: event.target.value,
            }))
          }}
          className="border-control-border h-11 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
        >
          {ordered.map((category) => (
            <option key={category.id} value={category.id}>
              {paths.get(category.id)}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" size="sm" disabled={!isChanged || isSaving}>
        Save
      </Button>
      <p
        role={message?.kind === 'refused' ? 'alert' : 'status'}
        className={
          message?.kind === 'refused'
            ? 'type-small text-destructive'
            : 'type-small text-muted-foreground'
        }
      >
        {message?.text}
      </p>
    </form>
  )
}
