import type {
  LocalCategory,
  OfflineCompletion,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { getCategoryPath } from '@corelive/live-editor/categoryHierarchy'
import { COMPLETED_TITLE_MAX_LENGTH } from '@corelive/live-editor/checkbox-lines'
import { Button } from '@corelive/live-editor/ui/button'

import type { PressPlace } from './useSingleUndo'

/** The words of the row come first; its buttons turn to ink when they are wanted. */
const ROW_ACTION_CLASS =
  'text-[13px] font-normal text-muted-foreground hover:text-foreground focus-visible:text-foreground'

/**
 * One finished line: its words, then its time and category, with what can be done about it.
 *
 * {@link NativeDetails} and {@link YourYear} list lines with it, so a line looks the same and can
 * be taken back in both. "Change category" needs another category to change to. A line whose words
 * are on CoreLive Dashboard only has no buttons, because there is nothing to put back in the note.
 * @param clock - From `lineClock`, one for the whole list.
 * @param busy - A command is running, so a second one has to wait.
 * @param note - A word about its way to CoreLive Dashboard, or nothing.
 * @example <FinishedLineRow line={line} clock={clock} categories={categories} busy={false} onUndo={undo} onMove={move} />
 */
export function FinishedLineRow<
  Line extends Pick<OfflineCompletion, 'id' | 'completedAt'> & {
    title: string | null
    categoryId: string | null
  },
>({
  line,
  clock,
  categories,
  busy,
  note = null,
  onUndo,
  onMove,
}: {
  line: Line
  clock: Intl.DateTimeFormat
  categories: LocalCategory[]
  busy: boolean
  note?: string | null
  /** From {@link useSingleUndo}. */
  onUndo: (line: Line, place: PressPlace | null) => void
  onMove: (line: Line) => void
}) {
  const textId = `line-${line.id}`
  const category = categories.find(({ id }) => id === line.categoryId)
  // A category that only holds old lines is no place to go to, but a line can leave it.
  const canMove = categories.some(
    ({ id, removed, historical }) =>
      !removed && !historical && id !== line.categoryId,
  )
  return (
    <li
      // "Show more" moves the focus here, so that the Tab key goes on with the new rows.
      tabIndex={-1}
      className="border-t border-border pb-1 pt-3 outline-none first:border-t-0 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p
        id={textId}
        className="wrap-anywhere data-missing:text-muted-foreground whitespace-pre-wrap leading-5"
        data-missing={line.title === null || undefined}
      >
        {line.title ?? 'The text of this line is on CoreLive Dashboard.'}
        {/* A longer line is cut here; Undo brings all of it back. */}
        {line.title?.length === COMPLETED_TITLE_MAX_LENGTH && '…'}
      </p>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3">
        <p className="type-small wrap-anywhere text-muted-foreground">
          <time
            dateTime={new Date(line.completedAt).toISOString()}
            className="tabular-nums"
          >
            {clock.format(line.completedAt)}
          </time>
          {category && (
            <>
              {' · '}
              <span>{getCategoryPath(category, categories)}</span>
            </>
          )}
          {note && ` · ${note}`}
        </p>
        {line.title !== null && (
          <div className="-mr-2.5 ml-auto flex">
            <Button
              variant="ghost"
              size="sm"
              className={ROW_ACTION_CLASS}
              aria-describedby={textId}
              title="Open the line again in its note"
              disabled={busy}
              // The key of a button has no count of clicks.
              onClick={({ detail, clientX, clientY }) =>
                onUndo(line, detail > 0 ? { x: clientX, y: clientY } : null)
              }
            >
              Undo
            </Button>
            {canMove && (
              <Button
                variant="ghost"
                size="sm"
                className={ROW_ACTION_CLASS}
                aria-describedby={textId}
                disabled={busy}
                onClick={() => onMove(line)}
              >
                Change category
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  )
}
