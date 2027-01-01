import { useState, type FocusEvent } from 'react'

import type { AuthFieldName, AuthReason } from './authReasons'
import { checkSignUpField } from './checkSignUpField'

/**
 * Keeps the reasons of one form, and takes each one away as soon as somebody corrects its field.
 * @param checked - The fields whose rules are checked when somebody leaves them. An old password may break the rule
 * of today, so the sign-in does not check it.
 * @returns
 * - `reasonFor`: the reason of a field, or of the whole form for `null`
 * - `show`: puts new reasons in place of all old ones, and the keyboard into the first wrong field
 * - `correct`: forgets the reason of the field that somebody types in, and the one of the form
 * - `checkLeft`: says which rule is broken in a field that somebody leaves. An empty field is no mistake yet
 * @example
 * const { reasonFor, show, correct, checkLeft } = useReasons(['username'])
 * <form onInput={correct} onBlur={checkLeft}><AuthField name="username" reason={reasonFor('username')?.text} /></form>
 */
export function useReasons(checked: readonly AuthFieldName[] = []): {
  reasonFor: (field: AuthFieldName | null) => AuthReason | undefined
  show: (reasons: AuthReason[], form: HTMLFormElement | null) => void
  correct: (event: { target: EventTarget }) => void
  checkLeft: (event: FocusEvent) => void
} {
  const [reasons, setReasons] = useState<AuthReason[]>([])
  return {
    reasonFor: (field) => reasons.find((reason) => reason.field === field),
    show: (next, form): void => {
      setReasons(next)
      const names = new Set(next.map(({ field }) => field))
      const wrong = [...(form?.querySelectorAll('input') ?? [])].find((input) =>
        // The fields carry the names that the reasons have.
        (names as ReadonlySet<string | null>).has(input.name),
      )
      wrong?.focus()
      // A refused password is of no use any more, and nobody sees what stands in the field. So typing replaces it.
      if (
        next.some(({ field, code }) => field === 'password' && code !== 'rule')
      )
        if (wrong?.name === 'password') wrong.select()
    },
    correct: ({ target }): void => {
      if (!(target instanceof HTMLInputElement)) return
      setReasons((old) =>
        old.filter(({ field }) => field !== null && field !== target.name),
      )
    },
    checkLeft: ({ target }): void => {
      if (!(target instanceof HTMLInputElement)) return
      const field = checked.find((name) => name === target.name)
      const text = checkSignUpField(target.name, target.value)
      if (field === undefined || text === null) return
      setReasons((old) => [
        ...old.filter((reason) => reason.field !== field),
        { field, code: 'rule', text },
      ])
    },
  }
}
