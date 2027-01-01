import type { LocalCategory } from '@corelive/desktop-contract/offline-workspace-v2'
import { getCategoryPath } from '@corelive/live-editor/categoryHierarchy'
import { COMPLETED_TITLE_MAX_LENGTH } from '@corelive/live-editor/checkbox-lines'
import { Button } from '@corelive/live-editor/ui/button'
import type { MouseEvent } from 'react'

import { CategoryMenu } from './CategoryMenu'
import type { LineRow } from './openedRows'
import { pressOnce } from './pressOnce'

/** The words of the row come first; its buttons turn to ink when they are wanted. */
const ROW_ACTION_CLASS =
  'text-[13px] font-normal text-muted-foreground hover:text-foreground focus-visible:text-foreground'

/** What a row needs to know about a finished line. The words of some are on CoreLive Dashboard only. */
export interface ListedLine {
  id: string
  title: string | null
  completedAt: number
  categoryId: string | null
}

/** What can be done with a line of a list; {@link NativeEditor} does it for both lists. */
export interface LineActions<Line> {
  onUndo: (line: Line) => Promise<void>
  onFinishAgain: (line: Line, noteId: string) => Promise<void>
  onMove: (line: Line, categoryId: string) => Promise<void>
  onOpenNote: (categoryId: string) => Promise<void>
}

/** Does something once for a press, and nothing for the second half of a double-click.
 * The button has another meaning by then.
 * @example <Button onClick={once(() => onUndo(line))} />
 */
const once =
  (action: () => Promise<void>) =>
  (event: MouseEvent): void => {
    if (event.detail <= 1) void action()
  }

/**
 * One finished line: its words, then its time and category, with what can be done about it.
 *
 * {@link NativeDetails} and {@link YourYear} list lines with it, so a line looks the same and can be taken back in
 * both. After Undo the row stays and says where the line is open. A line whose words are on CoreLive Dashboard only
 * has no buttons, because there is nothing to put back in the note.
 * @param clock - From `lineClock`, one for the whole list.
 * @param busy - A command is running, so a second one has to wait.
 * @param selectedCategoryId - The note that is open behind the list.
 * @param note - A word about its way to CoreLive Dashboard, or nothing.
 * @example <FinishedLineRow row={row} clock={clock} categories={categories} selectedCategoryId={id} busy={false} {...actions} />
 */
export function FinishedLineRow<Line extends ListedLine>({
  row: { line, opened },
  clock,
  categories,
  selectedCategoryId,
  busy,
  note = null,
  onUndo,
  onFinishAgain,
  onMove,
  onOpenNote,
}: {
  row: LineRow<Line>
  clock: Intl.DateTimeFormat
  categories: LocalCategory[]
  selectedCategoryId: string
  busy: boolean
  note?: string | null
} & LineActions<Line>) {
  const textId = `line-${line.id}`
  const category = categories.find(
    ({ id }) => id === (opened ? opened.noteId : line.categoryId),
  )
  const place = category ? getCategoryPath(category, categories) : null
  const action = {
    variant: 'ghost',
    size: 'sm',
    className: ROW_ACTION_CLASS,
    'aria-describedby': textId,
    disabled: busy,
    onKeyDown: pressOnce,
  } as const
  return (
    <li
      // "Show more" moves the focus here, so that the Tab key goes on with the new rows.
      tabIndex={-1}
      className="border-t border-border pt-3 pb-1 outline-none first:border-t-0 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p
        id={textId}
        className="leading-5 wrap-anywhere whitespace-pre-wrap data-missing:text-muted-foreground"
        data-missing={line.title === null || undefined}
      >
        {line.title ?? 'The text of this line is on CoreLive Dashboard.'}
        {/* A longer line is cut here; Undo brings all of it back. */}
        {line.title?.length === COMPLETED_TITLE_MAX_LENGTH && '…'}
      </p>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3">
        <p
          className="type-small wrap-anywhere text-muted-foreground data-opened:text-foreground"
          data-opened={opened !== null || undefined}
          role={opened ? 'status' : undefined}
        >
          {opened ? (
            <>
              Open again in {place ?? 'its category'}
              {opened.isNewLine &&
                ', in a new line. The note no longer had it as you finished it.'}
            </>
          ) : (
            <>
              <time
                dateTime={new Date(line.completedAt).toISOString()}
                className="tabular-nums"
              >
                {clock.format(line.completedAt)}
              </time>
              {place && (
                <>
                  {' · '}
                  <span>{place}</span>
                </>
              )}
              {note && ` · ${note}`}
            </>
          )}
        </p>
        {line.title !== null && (
          <div className="-mr-2.5 ml-auto flex">
            {/* One button with two meanings keeps the focus, and the next row stays where it is. */}
            {(!opened || (category && !category.notesOnly)) && (
              <Button
                {...action}
                title={
                  opened
                    ? 'Finish the line with its old time'
                    : 'Open the line again in its note'
                }
                onClick={once(async () =>
                  opened ? onFinishAgain(line, opened.noteId) : onUndo(line),
                )}
              >
                {opened ? 'Finish again' : 'Undo'}
              </Button>
            )}
            {opened && opened.noteId !== selectedCategoryId && (
              <Button
                {...action}
                onClick={once(async () => onOpenNote(opened.noteId))}
              >
                Open note
              </Button>
            )}
            {!opened && (
              <CategoryMenu
                categories={categories}
                currentId={line.categoryId}
                onChoose={async (categoryId) => onMove(line, categoryId)}
                {...action}
              />
            )}
          </div>
        )}
      </div>
    </li>
  )
}
