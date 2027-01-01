'use client'

import { Check, Eye, EyeOff } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/**
 * One field of the sign-in and sign-up forms: its name, the field, and one line below it.
 *
 * The line says the rule of the field, or the reason why it was refused, never both. Its room is always there,
 * so a mistake moves no button away from under the pointer. A reason is read out, because the keyboard is often
 * in the field already.
 * @param name - The name that the browser and password managers know.
 * @param label - What to type.
 * @param note - The rule, before anybody breaks it.
 * @param isMet - Whether the rule is kept. It gets a check mark then.
 * @param remark - Stands behind the rule until it is kept. This page cannot check it, so it never stands beside the check mark.
 * @param reason - What is wrong. It marks the field too.
 * @param news - What became of a press on `action`. It stands in the line too, and says nothing about the field.
 * @param action - A link at the end of the label, such as "Forgot password?". With the keyboard it comes after the
 * field, because Tab and Enter after an address must never press it.
 * @example <AuthField name="username" label="Username" note="4 or more letters." reason={reasons.username} />
 */
export function AuthField({
  name,
  label,
  note,
  isMet = false,
  remark,
  reason,
  news,
  action,
  type,
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'name'> & {
  name: string
  label: string
  note?: string
  isMet?: boolean
  remark?: string
  reason?: ReactNode
  news?: ReactNode
  action?: ReactNode
}) {
  const [isShown, setIsShown] = useState(false)
  const isPassword = type === 'password'
  const hasLine = Boolean(reason ?? note)
  return (
    <div className="relative">
      <Label htmlFor={name} className="mb-2 leading-5">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={name}
          name={name}
          type={isPassword && isShown ? 'text' : type}
          aria-invalid={reason ? true : undefined}
          aria-describedby={hasLine ? `${name}-line` : undefined}
          // A phone would write "Hana_k" and correct it into a word.
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={cn(
            'bg-background pointer-coarse:text-base',
            isPassword && 'pr-11',
            className,
          )}
          {...props}
        />
        {isPassword ? (
          <button
            type="button"
            aria-label={isShown ? 'Hide password' : 'Show password'}
            onClick={() => setIsShown(!isShown)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            {isShown ? (
              <EyeOff aria-hidden="true" className="size-4" />
            ) : (
              <Eye aria-hidden="true" className="size-4" />
            )}
          </button>
        ) : null}
      </div>
      {action ? (
        // As high as the label; a finger gets more room above and below it.
        <div className="absolute top-0 right-0 flex h-5 items-center">
          {action}
        </div>
      ) : null}
      <div className="mt-1.5 min-h-5 type-small text-pretty">
        <div id={`${name}-line`}>
          {reason ? (
            // A link in it is as high as a finger needs, and may not make the line higher.
            <p
              role="alert"
              className="text-destructive pointer-coarse:[&_a]:-my-3 pointer-coarse:[&_button]:-my-3"
            >
              {reason}
            </p>
          ) : note ? (
            // Both stand on the same place. So the line is as high as the longer one, and nothing moves while somebody types.
            <p className="grid text-muted-foreground *:[grid-area:1/1]">
              {remark ? (
                // Behind the check mark the remark would read as checked too.
                <span aria-hidden={isMet} className={cn(isMet && 'invisible')}>
                  {note} {remark}
                </span>
              ) : null}
              {isMet || !remark ? (
                <span>
                  {isMet ? (
                    <>
                      <Check
                        aria-hidden="true"
                        className="mr-1 inline size-3.5 align-[-0.15em] text-foreground"
                      />
                      <span className="sr-only">Done: </span>
                    </>
                  ) : null}
                  {note}
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
        {news}
      </div>
    </div>
  )
}
