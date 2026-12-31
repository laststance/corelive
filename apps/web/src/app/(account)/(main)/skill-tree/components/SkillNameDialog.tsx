'use client'

import { ORPCError, ResponseError } from '@orpc/client'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { match } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { SKILL_NAME_MAX_LENGTH } from '@/server/schemas/skillTree'

import type { SkillNodeId, SkillNodeName } from '../lib/domain-types'

/** Value for a skill that stands on its own; the others are numbers. */
const TOP = 'top'

interface SkillNameDialogProps {
  /** What it asks for: a name and a place, only a name, or only a place. */
  mode: 'add' | 'rename' | 'move'
  /** The skill's name now, or null to add a new skill. */
  currentName: string | null
  /** The skill that it stands in now. */
  currentParentId?: SkillNodeId | null
  /** Skills that it can stand in. A skill that holds others can stand in none. */
  parents?: { id: SkillNodeId; name: SkillNodeName }[]
  /** Whether other skills stand in it; it then stays on its own. */
  holdsSkills?: boolean
  /** Saves the name; a rejection keeps the dialog open and shows why. */
  onSave: (name: string, parentId: SkillNodeId | null) => Promise<void>
  onClose: () => void
  /** Puts focus back; the opener may be behind a popover that is gone by then. */
  onReturnFocus: () => void
}

/**
 * Asks for the name of a new skill, or for another name or place of an existing one.
 *
 * {@link SkillTreeView} mounts it when it opens, from "Add skill" and from "Rename" and "Move" in
 * {@link NodePopover}.
 * @example
 * <SkillNameDialog mode="add" currentName={null} onSave={addSkill} onClose={close} onReturnFocus={focusAddButton} />
 */
export function SkillNameDialog({
  mode,
  currentName,
  currentParentId = null,
  parents = [],
  holdsSkills = false,
  onSave,
  onClose,
  onReturnFocus,
}: SkillNameDialogProps) {
  const inputId = useId()
  const errorId = useId()
  const parentSelectId = useId()
  const [chosenParentId, setParentId] = useState<SkillNodeId | null>(
    currentParentId,
  )
  // Another tab can remove the chosen one; the new skill then stands on its own.
  const parentId = parents.some(({ id }) => id === chosenParentId)
    ? chosenParentId
    : null
  const [name, setName] = useState(currentName ?? '')
  const [error, setError] = useState('')
  const [isNameRefused, setIsNameRefused] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  /** Without a place to go to there is nothing to save. */
  const canChange = mode !== 'move' || parents.length > 0
  const canSave =
    !isSaving &&
    (mode === 'move' ? parentId !== currentParentId : name.trim() !== '')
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
      await onSave(name.trim(), parentId)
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
      setIsNameRefused(
        failure instanceof ORPCError && failure.code === 'CONFLICT',
      )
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
            {match(mode)
              .with('add', () => 'Add skill')
              .with('rename', () => 'Rename skill')
              .with('move', () => `Move ${currentName}`)
              .exhaustive()}
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          {mode === 'move' ? null : (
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
                // Without a connection the name is fine.
                aria-invalid={isNameRefused}
                aria-describedby={error === '' ? undefined : errorId}
                onChange={(event) => {
                  setName(event.target.value)
                  setError('')
                  setIsNameRefused(false)
                }}
                onKeyDown={(event) => {
                  // This Enter only ends a Japanese composition.
                  if (event.nativeEvent.isComposing || event.keyCode === 229)
                    if (event.key === 'Enter') event.preventDefault()
                }}
              />
            </div>
          )}
          {mode !== 'rename' && parents.length > 0 ? (
            <div className="space-y-1">
              <Label htmlFor={parentSelectId}>Inside</Label>
              <Select
                value={parentId === null ? TOP : String(parentId)}
                disabled={isSaving}
                onValueChange={(value) =>
                  setParentId(value === TOP ? null : Number(value))
                }
              >
                <SelectTrigger id={parentSelectId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TOP}>On its own</SelectItem>
                  {parents.map((parent) => (
                    <SelectItem key={parent.id} value={String(parent.id)}>
                      {parent.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {mode === 'move' && parents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {holdsSkills
                ? `${currentName} has skills inside, so it cannot go into another one. Move those out first.`
                : 'There is no other skill that it can go into.'}
            </p>
          ) : null}
          {mode !== 'move' && name.length >= SKILL_NAME_MAX_LENGTH ? (
            <p role="status" className="text-sm text-muted-foreground">
              A name has up to {SKILL_NAME_MAX_LENGTH} characters.
            </p>
          ) : null}
          {error === '' ? null : (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {canChange ? 'Cancel' : 'Close'}
            </Button>
            {canChange ? (
              <Button type="submit" disabled={!canSave}>
                {match({ isNew: mode === 'add', isSaving })
                  .with({ isNew: true, isSaving: false }, () => 'Add')
                  .with({ isNew: true }, () => 'Adding…')
                  .with({ isSaving: false }, () => 'Save')
                  .otherwise(() => 'Saving…')}
              </Button>
            ) : null}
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
