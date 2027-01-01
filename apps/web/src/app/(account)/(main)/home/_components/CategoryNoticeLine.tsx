import { useRef, useState } from 'react'
import { match } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import { useCategoryMutations } from '@/hooks/useCategoryMutations'
import {
  setCategoryNotice,
  useCategoryNotice,
  type CategoryUndo,
} from '@/lib/categoryNotice'
import { cn } from '@/lib/utils'

import { categoryFormError } from './categoryFormError'
import { describeDayCount } from './describeDayCount'
import { followCategory } from './journalLink'

/**
 * One line that says what the last change of a category did, with Undo beside it.
 *
 * "Manage categories" has it above its list, and the sidebar below its own, so the way back is still there
 * after the dialog is closed. An undo that is refused says why, and can be pressed again.
 * @example <CategoryNoticeLine />
 */
export function CategoryNoticeLine({ className }: { className?: string }) {
  const notice = useCategoryNotice()
  const textRef = useRef<HTMLParagraphElement>(null)
  const [isUndoing, setIsUndoing] = useState(false)
  /** Why the undo of these very news did not work. */
  const [refusal, setRefusal] = useState<{
    undo: CategoryUndo
    reason: string
  } | null>(null)
  const { deleteMutation, updateMutation, restoreMutation } =
    useCategoryMutations({ isExplaining: () => true })

  /** Takes one change back and says what is true now. */
  const takeBack = async (undo: CategoryUndo): Promise<string> =>
    match(undo)
      .with({ kind: 'create' }, async ({ id, name }) => {
        await deleteMutation.mutateAsync({ id })
        return `${name} is gone again.`
      })
      .with({ kind: 'edit' }, async ({ id, data }) => {
        await updateMutation.mutateAsync({ id, data })
        return 'The category is as it was before.'
      })
      .with({ kind: 'delete' }, async ({ deleted, wasShown }) => {
        const { lineCount } = await restoreMutation.mutateAsync(deleted)
        if (wasShown) followCategory(deleted.destinationId, deleted.id)
        return describeReturn(deleted.name, lineCount, deleted.lines.length)
      })
      .exhaustive()

  const undo = async (change: CategoryUndo): Promise<void> => {
    // A second press would send it again.
    if (isUndoing) return
    setIsUndoing(true)
    setRefusal(null)
    try {
      const text = await takeBack(change)
      setCategoryNotice({ text })
      // The button goes away with its news; the next news stand in the same place.
      textRef.current?.focus()
    } catch (failure) {
      setRefusal({ undo: change, reason: categoryFormError(failure) })
    } finally {
      setIsUndoing(false)
    }
  }

  const change = notice?.undo
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 text-sm',
        notice === null && 'sr-only',
        className,
      )}
    >
      {/* Always there, so a screen reader hears a text that arrives. */}
      <p
        ref={textRef}
        data-category-notice
        role="status"
        tabIndex={-1}
        className="wrap-anywhere min-w-0 flex-1 basis-40 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {notice?.text}
        {refusal !== null && refusal.undo === change ? (
          <span className="block text-destructive">{refusal.reason}</span>
        ) : null}
      </p>
      {change ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={isUndoing}
          onClick={() => void undo(change)}
        >
          {isUndoing ? 'Undoing…' : 'Undo'}
        </Button>
      ) : null}
    </div>
  )
}

/** Says what came back with a category, also when a Mac has changed some of its lines meanwhile.
 * @example describeReturn('Work', 80, 86) // => 'Work is back with 80 of its 86 finished lines. A Mac has changed the others since.'
 */
function describeReturn(
  name: string,
  lineCount: number,
  oldCount: number,
): string {
  if (oldCount === 0) return `${name} is back.`
  if (lineCount === oldCount)
    return `${name} is back with its ${describeDayCount(lineCount)}.`
  return `${name} is back with ${lineCount} of its ${describeDayCount(oldCount)}. A Mac has changed the others since.`
}
