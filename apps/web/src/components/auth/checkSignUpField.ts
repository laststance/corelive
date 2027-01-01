/** What stands below a field of the sign-up form all the time, because a placeholder goes with the first letter. */
export const SIGN_UP_NOTES: Readonly<Record<string, string>> = {
  username: '4 or more letters, digits, - or _.',
  emailAddress: 'We send a code to it.',
  password: '8 or more characters.',
}

/** What only the service can check, so it never gets a check mark. */
export const PASSWORD_REMARK = 'Known stolen ones are refused.'

/** What the name is for. It gets no check mark either, because the name can be taken. */
export const USERNAME_REMARK = 'You can sign in with it.'

/** Says which part of an email address is missing.
 * @example checkAddress('hana@') // => 'The part after @ is missing.'
 */
function checkAddress(value: string): string | null {
  if (/^[^\s@]+@(?:[^\s@.]+\.)+[^\s@.]{2,}$/.test(value)) return null
  return /^[^\s@]+@$/.test(value)
    ? 'The part after @ is missing. Example: name@example.com'
    : 'Not an email address. Example: name@example.com'
}

/**
 * Checks what somebody typed into the sign-in or sign-up form against the rules that are known before
 * anything is sent.
 *
 * {@link useFormCare} calls it when a person leaves a field and when they press Continue, so nobody learns of
 * a missing letter only after an answer from the server. Whether a name is taken, only the server knows.
 * @param name - The name of Clerk's field; `identifier` is the one of the sign-in form.
 * @param typed - What stands in it.
 * @returns What to change, or null when the rules are kept, for an empty field, and for any other field.
 * @example checkSignUpField('username', 'ab') // => 'Use 4 or more letters, digits, - or _.'
 */
export function checkSignUpField(name: string, typed: string): string | null {
  // A space at the end of a name is a slip. In a password it is a character, and it is sent.
  const value = name === 'password' ? typed : typed.trim()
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
  if (value.length < 4) return 'Use 4 or more letters, digits, - or _.'
  if (value.length > 64) return 'Use 4 to 64 characters.'
  return /\D/.test(value) ? null : 'Add a letter to the username.'
}

/** Whether a field keeps its rule, as far as this page can know. An empty one does not yet.
 * @example keepsRule('password', 'long enough') // => true
 */
export function keepsRule(name: string, value: string): boolean {
  const sent = name === 'password' ? value : value.trim()
  return sent !== '' && checkSignUpField(name, value) === null
}
