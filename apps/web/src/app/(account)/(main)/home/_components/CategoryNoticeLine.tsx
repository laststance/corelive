import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { match } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import { useCategoryMutations } from '@/hooks/useCategoryMutations'
import {
  setCategoryNotice,
  useCategoryNotice,
  type CategoryUndo,
} from '@/lib/categoryNotice'
import { orpc } from '@/lib/orpc/client-query'
import { cn } from '@/lib/utils'
import type { CategoryWithCount } from '@/server/schemas/category'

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
  const queryClient = useQueryClient()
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
        const { movedToCategoryId } = await deleteMutation.mutateAsync({ id })
        followCategory(id, movedToCategoryId)
        return `${name} is gone again.`
      })
      .with({ kind: 'edit' }, async ({ id, before, after }) => {
        const { categories } = await queryClient.fetchQuery({
          ...orpc.category.list.queryOptions({}),
          staleTime: 0,
          networkMode: 'always',
          retry: false,
        })
        const now = categories.find((category) => category.id === id)
        // Another tab or a Mac has the last word about what it changed.
        if (now && !isMatch(now, after))
          return 'Nothing was undone, because the category was changed again since.'
        await updateMutation.mutateAsync({ id, data: before })
        return 'The category is as it was before.'
      })
      .with({ kind: 'delete' }, async ({ deleted, wasShown }) => {
        const { name, lineCount } = await restoreMutation.mutateAsync(deleted)
        if (wasShown) followCategory(deleted.destinationId, deleted.id)
        return describeReturn(
          { before: deleted.name, now: name },
          deleted.lines.length - lineCount,
        )
      })
      .exhaustive()

  const undo = async (change: CategoryUndo): Promise<void> => {
    // A second press would send it again.
    if (isUndoing) return
    setIsUndoing(true)
    setRefusal(null)
    try {
      const text = await takeBack(change)
      setCategoryNotice(queryClient, { text })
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

/** Whether a category still has the values that a change gave it.
 * @example isMatch(work, { color: 'rose' }) // => true
 */
function isMatch(
  category: CategoryWithCount,
  values: Extract<CategoryUndo, { kind: 'edit' }>['after'],
): boolean {
  return (
    (values.name === undefined || values.name === category.name) &&
    (values.color === undefined || values.color === category.color) &&
    (values.parentId === undefined || values.parentId === category.parentId)
  )
}

/** Says what came back with a category: under which name, and whether a Mac has changed some of its lines meanwhile.
 * @param name - The name before the deletion, and the one it has now.
 * @param leftCount - Lines that stay where they are, because somebody has changed them since.
 * @example describeReturn({ before: 'Work', now: 'Work 2' }, 0) // => 'Work is back as Work 2, because its name is taken by now.'
 */
function describeReturn(
  name: { before: string; now: string },
  leftCount: number,
): string {
  const back =
    name.now === name.before
      ? `${name.before} is back with its lines.`
      : `${name.before} is back as ${name.now}, because its name is taken by now.`
  return leftCount === 0
    ? back
    : `${back} ${describeDayCount(leftCount)} ${leftCount === 1 ? 'was' : 'were'} changed on a Mac since, and ${leftCount === 1 ? 'stays' : 'stay'} where ${leftCount === 1 ? 'it is' : 'they are'}.`
}
