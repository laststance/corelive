import type { AuthReason } from './authReasons'

/** What became of the last code: when it left, and whether it took the place of another one; or why it did not. */
export type SentCode = { at: number; isNew: boolean } | AuthReason

/** Turns the answer to a sending into what {@link CodeStep} is told. Both forms call it, and keep the result with
 * their step.
 * @param lost - The answer of {@link useAsk}; null when the code left.
 * @param isNew - Whether it takes the place of another one.
 * @example noteSending(await ask('send', sendCode)) // => { at: 1798784450441, isNew: false }
 */
export const noteSending = (
  lost: AuthReason[] | null,
  isNew = false,
): SentCode => lost?.[0] ?? { at: Date.now(), isNew }
