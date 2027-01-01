import { isClerkAPIResponseError } from '@clerk/nextjs/errors'

import { CLERK_TEXTS } from '@/lib/clerkLook'

import { LostAnswer } from './authAnswers'

/** The fields of our forms, by the names that Clerk uses for them. */
export type AuthFieldName =
  'identifier' | 'emailAddress' | 'username' | 'password' | 'code'

/** Why a step of the sign-in did not work, and where that is said. */
export interface AuthReason {
  /** The field below which the sentence stands; null for a sentence about the whole form. */
  field: AuthFieldName | null
  /** Clerk's stable name of the mistake, or one of ours. */
  code: string
  text: string
}

/** What {@link AuthReason.code} says when nobody answered. */
export const NO_ANSWER = 'no_answer'

/** Said at a form for a refusal that has no words here. */
export const UNKNOWN_REFUSAL =
  'That did not work. Check what you typed and try again, or choose another way.'

/** Said when not even the script of Clerk came, which is not the fault of what somebody typed. */
export const NOT_LOADED: AuthReason = {
  field: null,
  code: 'not_loaded',
  text: 'The sign-in service did not load. Check your connection. A blocker in the browser can stop it too, so allow this site there.',
}

/** Said after a press, when {@link NOT_LOADED} stands above the form already. */
export const STILL_NOT_LOADED: AuthReason = {
  field: null,
  code: 'not_loaded',
  text: 'The sign-in service did not load. Press “Reload the page” first.',
}

/** What Clerk says about a password for an account that has none. We say it after "Forgot password?" too. */
export const NO_PASSWORD: AuthReason = {
  field: null,
  code: 'strategy_for_user_invalid',
  text: 'This account has no password, because it was made with Google.',
}

/** What a refusal is about, where that is not just the field that it stands at. */
const ABOUT: Readonly<Record<string, readonly AuthFieldName[]>> = {
  // They hold for the account, whatever password stands there.
  user_locked: ['identifier'],
  factor_not_found: ['identifier'],
  [NO_PASSWORD.code]: ['identifier'],
  // A password is right or wrong for one account.
  form_password_incorrect: ['identifier', 'password'],
  form_password_compromised: ['identifier', 'password'],
}

/** Whether a reason is about something that stands in the form no more, because somebody has typed on. That nobody
 * answered is never outdated. {@link useReasons} asks it.
 * @param changed - The names of the fields that hold something else by now.
 * @example isOutdated(NO_PASSWORD, new Set(['identifier'])) // => true, because another account is meant now
 */
export const isOutdated = (
  { field, code }: AuthReason,
  changed: ReadonlySet<string>,
): boolean =>
  (ABOUT[code] ?? (field === null ? [] : [field])).some((name) =>
    changed.has(name),
  )

/** Clerk's names of the fields, as they come from its server. */
const FIELD_OF: Readonly<Record<string, AuthFieldName>> = {
  identifier: 'identifier',
  email_address: 'emailAddress',
  username: 'username',
  password: 'password',
  code: 'code',
}

/** Sentences for mistakes that Clerk's own form words badly or not at all. {@link CLERK_TEXTS} has the others. Where
 * another way in helps, {@link SignInForm} puts its button behind the sentence. */
const OUR_TEXTS: Readonly<Record<string, string>> = {
  // Short enough for one line, so that the button stays where it is.
  form_password_incorrect: 'Wrong password. Try again, or set a new one.',
  form_password_pwned: 'This password is known as stolen. Choose another.',
  [NO_PASSWORD.code]: NO_PASSWORD.text,
  form_password_compromised:
    'This password is in a public list of stolen passwords.',
  verification_expired: 'This code is too old. Send a new one.',
  verification_failed: 'These were too many wrong codes. Send a new one.',
  oauth_access_denied:
    'Google did not sign you in, because you or Google said no. Press “Continue with Google” again, or use your address.',
  oauth_email_domain_reserved_by_saml:
    'Google cannot sign in this address. Use your address and your password.',
}

/** Turns seconds into words for a person who waits.
 * @example writeWait(3540) // => '59 minutes'
 */
function writeWait(seconds: number): string {
  const minutes = Math.ceil(seconds / 60)
  return minutes === 1 ? 'one minute' : `${minutes} minutes`
}

/** Words for an error that no server has answered: a lost request, or something that Clerk cannot do here.
 * @example describeLocalError(new TypeError('Failed to fetch')).code // => 'no_answer'
 */
function describeLocalError(error: unknown): AuthReason {
  const code = error instanceof Error && 'code' in error ? error.code : null
  if (code === 'factor_not_found')
    return {
      field: null,
      code,
      text: 'This account cannot use a code here.',
    }
  // A request that got lost is a `TypeError` of the browser, one of these two of Clerk, or noticed by us.
  if (
    !(error instanceof Error) ||
    error instanceof LostAnswer ||
    error instanceof TypeError ||
    code === 'network_error' ||
    // What an older method of Clerk says about a request that got no answer.
    /\bResponse: 0\b/.test(error.message) ||
    code === 'clerk_offline'
  )
    return {
      field: null,
      code: NO_ANSWER,
      text: 'There was no answer. Check your connection, then try again.',
    }
  return {
    field: null,
    code: 'unexpected',
    text: 'That did not work, and it is not your connection. Try again, or choose another way.',
  }
}

/**
 * Turns a failed call into sentences that say what happened and what to press.
 *
 * {@link useAsk} calls it after every call to Clerk, so no sentence of Clerk's server reaches a person, and no
 * failure stays without one.
 * @param error - What Clerk returned or threw.
 * @returns One reason for each mistake that the server named, in its order; at least one.
 * @example
 * describeAuthError(error) // => [{ field: 'password', code: 'form_password_incorrect', text: 'This is not …' }]
 */
export function describeAuthError(error: unknown): AuthReason[] {
  // Only the server answers with this kind of error. Anything else did not get that far.
  if (!(error instanceof Error) || !isClerkAPIResponseError(error))
    return [describeLocalError(error)]
  if (error.status >= 500)
    return [
      {
        field: null,
        code: 'server',
        text: 'The sign-in service has a problem. It is not your connection. Wait a minute, then try again.',
      },
    ]
  const reasons = error.errors.map(({ code, meta }): AuthReason => {
    const param = meta?.paramName ?? ''
    if (code === 'user_locked') {
      const wait = meta?.lockoutExpiresInSeconds
      return {
        field: null,
        code,
        text: `These were too many tries, so this account is locked. ${wait ? `Try again in ${writeWait(wait)}.` : 'Wait an hour, then try again.'}`,
      }
    }
    if (code.startsWith('captcha'))
      return {
        field: null,
        code,
        text: 'CoreLive could not check that you are a person. A blocker in the browser can stop that, so allow this site there. Then try again.',
      }
    const texts: Readonly<Record<string, unknown>> =
      CLERK_TEXTS?.unstable__errors ?? {}
    const text =
      OUR_TEXTS[code] ?? texts[`${code}__${param}`] ?? texts[code] ?? null
    return typeof text === 'string'
      ? { field: FIELD_OF[param] ?? null, code, text }
      : {
          field: FIELD_OF[param] ?? null,
          code,
          text:
            error.status === 429
              ? 'Too many tries. Wait a minute, then try again.'
              : UNKNOWN_REFUSAL,
        }
  })
  return reasons.length > 0 ? reasons : describeAuthError(null)
}

/** Words for a no, or a failure, at Google. Clerk keeps it in the sign-in or sign-up that Google was opened with.
 * @example describeGoogleError({ code: 'oauth_access_denied' }).text // => 'Google did not sign you in, …'
 */
export function describeGoogleError(error: { code?: string }): AuthReason {
  return {
    field: null,
    code: error.code ?? 'google',
    text:
      error.code === 'oauth_access_denied'
        ? 'Google did not sign you in, because you or Google said no. Press “Continue with Google” again, or use your address.'
        : 'Google could not sign you in. Press “Continue with Google” again, or use your address.',
  }
}
