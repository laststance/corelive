import { useState, type FocusEvent } from 'react'

import { isOutdated, type AuthFieldName, type AuthReason } from './authReasons'
import { checkSignUpField } from './checkSignUpField'

/** Whether a field holds something else than what was sent. Spaces around a name are never sent, and Clerk keeps names
 * in small letters. In a password every character counts.
 * @example isOther('identifier', 'hana_k', 'Hana_k ') // => false
 */
const isOther = (
  name: string,
  sent: string | undefined,
  value: string,
): boolean =>
  sent !== undefined &&
  (name === 'password'
    ? sent !== value
    : sent.trim().toLowerCase() !== value.trim().toLowerCase())

/**
 * Keeps the reasons of one form, and takes each one away as soon as somebody corrects its field.
 * @param checked - The fields whose rules are checked when somebody leaves them. An old password may break the rule
 * of today, so the sign-in does not check it.
 * @returns
 * - `reasonFor`: the reason of a field, or of the whole form for `null`
 * - `show`: puts new reasons in place of all old ones, and the keyboard into the first wrong field. An answer comes
 * with what was `sent`: when somebody has typed on meanwhile, the keyboard stays there, and nothing is said about
 * words that are gone
 * - `correct`: forgets the reason of the field that somebody types in, and the one of the form
 * - `forget`: the same for a field that the page itself writes into
 * - `checkLeft`: says which rule is broken in a field that somebody leaves. An empty field is no mistake yet
 * @example
 * const { reasonFor, show, correct, checkLeft } = useReasons(['username'])
 * <form onInput={correct} onBlur={checkLeft}><AuthField name="username" reason={reasonFor('username')?.text} /></form>
 */
export function useReasons(checked: readonly AuthFieldName[] = []): {
  reasonFor: (field: AuthFieldName | null) => AuthReason | undefined
  show: (
    reasons: AuthReason[],
    form: HTMLFormElement | null,
    sent?: Readonly<Record<string, string>>,
  ) => void
  correct: (event: { target: EventTarget }) => void
  forget: (name: string) => void
  checkLeft: (event: FocusEvent) => void
} {
  const [reasons, setReasons] = useState<AuthReason[]>([])
  const forget = (name: string): void => {
    const changed = new Set([name])
    setReasons((old) =>
      old.filter(
        (reason) => reason.field !== null && !isOutdated(reason, changed),
      ),
    )
  }
  return {
    forget,
    reasonFor: (field) => reasons.find((reason) => reason.field === field),
    show: (all, form, sent = {}): void => {
      // The fields carry the names that the reasons have.
      const inputs = [...(form?.querySelectorAll('input') ?? [])]
      const changed = new Set(
        inputs
          .filter(({ name, value }) => isOther(name, sent[name], value))
          .map(({ name }) => name),
      )
      const next = all.filter((reason) => !isOutdated(reason, changed))
      setReasons((old) => [
        // A mistake in the newer words, named when somebody left the field.
        ...old.filter(({ field }) => field !== null && changed.has(field)),
        ...next,
      ])
      if (changed.size > 0) return
      const names = new Set(next.map(({ field }) => field))
      const wrong = inputs.find((input) =>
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
      if (target instanceof HTMLInputElement) forget(target.name)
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
