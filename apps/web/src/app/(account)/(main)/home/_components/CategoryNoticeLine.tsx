import { ORPCError } from '@orpc/client'
import { useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useRef } from 'react'
import { match } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import { useCategoryMutations } from '@/hooks/useCategoryMutations'
import {
  beginCategoryUndo,
  finishCategoryUndo,
  putNewsAway,
  refuseCategoryUndo,
  useCategoryNews,
  type CategoryUndo,
} from '@/lib/categoryNotice'
import { cn } from '@/lib/utils'
import {
  CATEGORY_CHANGED_SINCE,
  type DeletedCategory,
  type RestoredCategory,
} from '@/server/schemas/category'

import { categoryFormError } from './categoryFormError'
import { describeDayCount } from './describeDayCount'
import { leaveCategory, returnToCategory } from './journalLink'

/**
 * Says what the last change of a category did, with Undo beside it. After an Undo the change before it stands
 * there with its own, so a person can go back step by step.
 *
 * "Manage categories" has it above its list. The sidebar has it at its end, outside of what scrolls, so it is
 * always in view, and EXP+ below its circles. An undo that is refused says why, and can be pressed again. Who has read
 * it can put it away.
 * @example <CategoryNoticeLine />
 */
export function CategoryNoticeLine({ className }: { className?: string }) {
  const queryClient = useQueryClient()
  const { text, steps, undoing, refusal } = useCategoryNews()
  const step = steps.at(-1)
  const textRef = useRef<HTMLParagraphElement>(null)
  const isUndoing = undoing !== null
  const { deleteMutation, updateMutation, restoreMutation } =
    useCategoryMutations({ isExplaining: () => true })

  /** Takes one change back and says what is true now. */
  const takeBack = async (
    undo: CategoryUndo,
  ): Promise<{ text: string; restored?: RestoredCategory }> =>
    match(undo)
      .with({ kind: 'create' }, async ({ id, after }) => {
        const { movedToCategoryId } = await deleteMutation.mutateAsync({
          id,
          expected: after,
        })
        leaveCategory(id, movedToCategoryId)
        return { text: `${after.name} is gone again.` }
      })
      .with({ kind: 'edit' }, async ({ id, before, after }) => {
        const { name } = await updateMutation.mutateAsync({
          id,
          data: before,
          expected: after,
        })
        return { text: describeOldValues(name, before, after) }
      })
      .with({ kind: 'delete' }, async ({ deleted, shownAt }) => {
        const restored = await restoreMutation.mutateAsync(deleted)
        returnToCategory(deleted.id, shownAt)
        return { text: describeReturn(deleted, restored), restored }
      })
      .exhaustive()

  const undoLast = async (): Promise<void> => {
    // A second press would send it again.
    if (isUndoing || !step) return
    beginCategoryUndo(queryClient, step)
    try {
      const { text: news, restored } = await takeBack(step.undo)
      finishCategoryUndo(queryClient, step, news, restored)
      // The button stays for the change before this one, or goes away with the last one.
      textRef.current?.focus()
    } catch (failure) {
      if (isUndoOver(failure)) {
        // Another try can never work, and the steps before this one must not wait behind it.
        finishCategoryUndo(
          queryClient,
          step,
          describeLateUndo(step.undo, failure),
        )
        textRef.current?.focus()
      } else refuseCategoryUndo(queryClient, step, categoryFormError(failure))
    }
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 text-sm',
        text === null && !step && 'sr-only',
        className,
      )}
    >
      {/* Always there, so a screen reader hears a text that arrives. */}
      <div
        ref={textRef}
        data-category-notice
        role="status"
        tabIndex={-1}
        className="min-w-0 flex-1 basis-40 rounded-sm wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {text ? <p>{text}</p> : null}
        {step ? (
          <p className={cn(text && 'text-muted-foreground')}>
            {text ? `Before that: ${step.text}` : step.text}
          </p>
        ) : null}
        {refusal !== null && refusal.step === step ? (
          <p className="text-destructive">{refusal.reason}</p>
        ) : null}
      </div>
      {step ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={isUndoing}
          onClick={() => void undoLast()}
        >
          {isUndoing ? 'Undoing…' : 'Undo'}
        </Button>
      ) : null}
      {text !== null || step ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          title="Put this message away"
          aria-label="Put this message away"
          aria-disabled={isUndoing}
          className="-ml-2 size-8 text-muted-foreground pointer-coarse:size-11"
          onClick={() => {
            if (isUndoing) return
            putNewsAway(queryClient)
            // The button goes away with the message.
            textRef.current?.focus()
          }}
        >
          <X aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  )
}

/** Whether an Undo cannot work any more: somebody has gone on with the category, has taken its name, or it is gone.
 * @example isUndoOver(new ORPCError('NOT_FOUND')) // => true
 */
function isUndoOver(
  failure: unknown,
): failure is ORPCError<string, { reason?: string } | undefined> {
  return (
    failure instanceof ORPCError &&
    // A move back can also be against the rules by now: a category with others inside takes no parent.
    ['NOT_FOUND', 'CONFLICT', 'BAD_REQUEST'].includes(failure.code)
  )
}

/** Says why nothing was taken back, and that this is no failure.
 * @example describeLateUndo({ kind: 'create', id: 9, after: { name: 'Garden' } }, failure) // => 'Garden stays, because it was changed or got something in it since.'
 */
function describeLateUndo(
  undo: CategoryUndo,
  failure: ORPCError<string, { reason?: string } | undefined>,
): string {
  if (failure.code === 'NOT_FOUND')
    return 'Nothing was undone, because a category of this change is gone by now.'
  // Another category has the old name by now, or the old place takes none any more.
  if (failure.data?.reason !== CATEGORY_CHANGED_SINCE)
    return `Nothing was undone. ${failure.message.replace(/\.?$/, '.')}`
  return match(undo)
    .with(
      { kind: 'create' },
      ({ after }) =>
        `${after.name} stays, because it was changed or got something in it since.`,
    )
    .with(
      { kind: 'edit' },
      () => 'Nothing was undone, because the category was changed again since.',
    )
    .with(
      { kind: 'delete' },
      ({ deleted }) =>
        `Nothing was undone, because ${deleted.name} was brought back elsewhere.`,
    )
    .exhaustive()
}

/** Names the category after the Undo of a change, and says what is as it was.
 * @example describeOldValues('Reading', { name: 'Reading' }, { name: 'Books' }) // => 'Books is called Reading again.'
 */
function describeOldValues(
  name: string,
  before: Extract<CategoryUndo, { kind: 'edit' }>['before'],
  after: Extract<CategoryUndo, { kind: 'edit' }>['after'],
): string {
  return match(Object.keys(before))
    .with(['name'], () => `${after.name} is called ${name} again.`)
    .with(['color'], () => `${name} has its old color again.`)
    .with(['parentId'], () => `${name} is in its old place again.`)
    .otherwise(() => `${name} is as it was before.`)
}

/** Says what came back with a category: under which name, and how many of its lines.
 * @example describeReturn(deleted, restored) // => 'Work is back with its 86 finished lines.'
 */
function describeReturn(
  deleted: DeletedCategory,
  restored: RestoredCategory,
): string {
  const back =
    restored.name === deleted.name
      ? `${deleted.name} is back`
      : `${deleted.name} is back as ${restored.name}, because its name is taken by now`
  if (deleted.lineCount === 0) return `${back}.`
  if (restored.lineCount === deleted.lineCount)
    return restored.name === deleted.name
      ? `${back} with its ${describeDayCount(deleted.lineCount)}.`
      : `${back}. Its ${describeDayCount(deleted.lineCount)} came along.`
  return `${back}, with ${restored.lineCount} of its ${describeDayCount(deleted.lineCount)}. The others were changed or undone since.`
}
