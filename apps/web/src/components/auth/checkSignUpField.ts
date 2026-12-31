/** What stands below a field of the sign-up form all the time, because a placeholder goes with the first letter. */
export const SIGN_UP_NOTES: Readonly<Record<string, string>> = {
  username: 'You can sign in with it. 4 or more letters, digits, - or _.',
  emailAddress: 'We send a code to it.',
  password: '8 or more characters, and not from a list of stolen passwords.',
}

/** Says which part of an email address is missing.
 * @example checkAddress('hana@') // => 'The part after @ is missing.'
 */
function checkAddress(value: string): string | null {
  if (/^[^\s@]+@(?:[^\s@.]+\.)+[^\s@.]{2,}$/.test(value)) return null
  return /^[^\s@]+@$/.test(value)
    ? 'The part after @ is missing. Example: name@example.com'
    : 'This address is not complete. Example: name@example.com'
}

/**
 * Checks what somebody typed into the sign-in or sign-up form against the rules that are known before
 * anything is sent.
 *
 * {@link useFormCare} calls it when a person leaves a field and when they press Continue, so nobody learns of
 * a missing letter only after an answer from the server. Whether a name is taken, only the server knows.
 * @param name - The name of Clerk's field; `identifier` is the one of the sign-in form.
 * @param value - What stands in it.
 * @returns What to change, or null when the rules are kept, for an empty field, and for any other field.
 * @example checkSignUpField('username', 'ab') // => 'Use 4 or more letters or digits.'
 */
export function checkSignUpField(name: string, value: string): string | null {
  if (value === '') return null
  // Without an @ it is a username, and an old one may be shorter than today's.
  if (name === 'identifier')
    return value.includes('@') ? checkAddress(value) : null
  if (name === 'emailAddress') return checkAddress(value)
  if (name === 'password')
    return value.length >= 8 ? null : 'Use at least 8 characters.'
  if (name !== 'username') return null
  if (!/^[\w-]*$/.test(value))
    return 'Use only letters, digits, - and _ in the username.'
  if (value.length < 4) return 'Use 4 or more letters or digits.'
  if (value.length > 64) return 'Use 4 to 64 characters.'
  return /\D/.test(value) ? null : 'Add a letter to the username.'
}
