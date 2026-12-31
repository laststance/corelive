'use client'

import { ORPCError } from '@orpc/client'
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
    setIsSaving(true)
    setError('')
    try {
      await onSave(name.trim())
      // Another dialog can be open by now.
      if (isOpen.current) onClose()
    } catch (failure) {
      if (!isOpen.current) {
        toast.error(explainRefusal(failure))
        return
      }
      setError(explainRefusal(failure))
      setIsSaving(false)
      // The pressed button went off while it saved, and Chrome dropped its focus.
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

/**
 * Says why the server did not change a skill. {@link SkillTreeView} uses it for removing, too.
 * @param failure - What the request rejected with.
 * @returns
 * - A taken name or a skill that is gone: the server's sentence, which is written for people
 * - Another refusal: nothing was saved
 * - No answer, or a server that failed: the change may have been saved
 * @example explainRefusal(new ORPCError('CONFLICT', { message: 'There\'s already …' }))
 */
export function explainRefusal(failure: unknown): string {
  if (
    !(failure instanceof ORPCError) ||
    failure.code === 'INTERNAL_SERVER_ERROR'
  )
    return "Couldn't confirm that change. Check your skills, then try again."
  return failure.code === 'CONFLICT' || failure.code === 'NOT_FOUND'
    ? failure.message
    : "Couldn't save that change — try again."
}
