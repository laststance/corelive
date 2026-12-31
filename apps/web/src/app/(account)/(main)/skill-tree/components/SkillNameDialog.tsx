'use client'

import { ORPCError, ResponseError } from '@orpc/client'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { SKILL_NAME_MAX_LENGTH } from '@/server/schemas/skillTree'

interface SkillNameDialogProps {
  /** The skill's name now, or null to add a new skill. */
  currentName: string | null
  /** Saves the name; a rejection keeps the dialog open and shows why. */
  onSave: (name: string) => Promise<void>
  onClose: () => void
  /** Puts focus back; the opener may be behind a popover that is gone by then. */
  onReturnFocus: () => void
}

/**
 * Asks for the name of a new skill, or for another name of an existing one.
 *
 * {@link SkillTreeView} mounts it when it opens, from "Add skill" and from "Rename" in
 * {@link NodePopover}.
 * @example
 * <SkillNameDialog currentName={null} onSave={addSkill} onClose={close} onReturnFocus={focusAddButton} />
 */
export function SkillNameDialog({
  currentName,
  onSave,
  onClose,
  onReturnFocus,
}: SkillNameDialogProps) {
  const inputId = useId()
  const errorId = useId()
  const [name, setName] = useState(currentName ?? '')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const canSave = name.trim() !== '' && !isSaving
  const field = useRef<HTMLInputElement>(null)
  /** False once the dialog is gone; its answer can still be on the way. */
  const isOpen = useRef(false)
  useCycleEffect(() => {
    isOpen.current = true
    return (): void => {
      isOpen.current = false
    }
  }, [])

  const save = async (): Promise<void> => {
    if (!canSave) return
    const pressed = document.activeElement
    setIsSaving(true)
    setError('')
    try {
      await onSave(name.trim())
      // Another dialog can be open by now.
      if (isOpen.current) onClose()
    } catch (failure) {
      const reason = explainRefusal(failure)
      if (!isOpen.current) {
        // Somebody else can be signed in by now, so a stored name stays out of it.
        toast.error(
          failure instanceof ORPCError && failure.code === 'CONFLICT'
            ? NOT_SAVED
            : reason,
        )
        return
      }
      setError(reason)
      setIsSaving(false)
      // The pressed button went off while it saved, and Chrome dropped its focus. Someone who went on to Cancel stays there.
      if (
        document.activeElement === pressed ||
        document.activeElement === document.body
      )
        field.current?.focus()
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="sm:max-w-sm"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onReturnFocus()
        }}
        onEscapeKeyDown={(event) => {
          // This Escape only ends a Japanese composition.
          if (event.isComposing || event.keyCode === 229) event.preventDefault()
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {currentName === null ? 'Add skill' : 'Rename skill'}
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="space-y-1">
            <Label htmlFor={inputId}>Name</Label>
            <Input
              ref={field}
              id={inputId}
              value={name}
              maxLength={SKILL_NAME_MAX_LENGTH}
              // The answer is about the name that was sent, and it closes the dialog.
              readOnly={isSaving}
              autoComplete="off"
              aria-invalid={error !== ''}
              aria-describedby={error === '' ? undefined : errorId}
              onChange={(event) => {
                setName(event.target.value)
                setError('')
              }}
              onKeyDown={(event) => {
                // This Enter only ends a Japanese composition.
                if (event.nativeEvent.isComposing || event.keyCode === 229)
                  if (event.key === 'Enter') event.preventDefault()
              }}
            />
            {error === '' ? null : (
              <p id={errorId} role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave}>
              {currentName === null ? 'Add' : 'Save'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Rejects a change that was not sent, because the browser is offline. */
export const NO_CONNECTION = new Error('No connection')

const NOT_SAVED = "Couldn't save that change — try again."

/**
 * Says why the server did not change a skill. {@link SkillTreeView} uses it for removing, too.
 * @param failure - What the request rejected with.
 * @returns
 * - A taken name or a skill that is gone: the server's sentence, which is written for people
 * - Offline or another refusal: nothing was saved
 * - No answer, or a server that failed: the change may have been saved
 * @example explainRefusal(new ORPCError('CONFLICT', { message: 'There\'s already …' }))
 */
export function explainRefusal(failure: unknown): string {
  if (failure === NO_CONNECTION)
    return "You're offline, so nothing was saved. Try again when you're back online."
  if (
    failure instanceof ORPCError &&
    (failure.code === 'CONFLICT' || failure.code === 'NOT_FOUND')
  )
    return failure.message
  // A host or gateway can answer instead of the app, without the app's kind of error.
  const answer = failure instanceof ORPCError ? failure.cause : failure
  return answer instanceof ResponseError && answer.response.status < 500
    ? NOT_SAVED
    : "Couldn't confirm that change. Check your skills, then try again."
}
