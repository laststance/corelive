import type { useClerk, useSignIn, useSignUp } from '@clerk/nextjs'

import type { AuthFlow } from './authFlow'

type SignIn = ReturnType<typeof useSignIn>['signIn']
type SignUp = ReturnType<typeof useSignUp>['signUp']

/** What a method of Clerk returns: no error means that nothing was refused, and not that somebody answered. */
export type ClerkCall = () => Promise<{ error: unknown }>

/** Stands for a request that got lost. {@link describeAuthError} has the words for it. */
export class LostAnswer extends Error {
  override readonly name = 'LostAnswer'
}

/**
 * Makes sure that a call to Clerk got an answer.
 *
 * Clerk reports no error when its request got lost, with or without a connection: "We sent a code" would then be
 * said about a code that never left. But each answer puts new objects into the sign-in or sign-up, also one that
 * says the same as before, and a lost request puts none. So the objects are compared, and not what they say.
 * @param read - Finds such an object. Before the script of Clerk is there it is another one at every look, so
 * {@link useAsk} waits for the script before it runs a call.
 */
function expectAnswer(call: ClerkCall, read: () => unknown): ClerkCall {
  return async () => {
    const before = read()
    const { error } = await call()
    if (error) return { error }
    return { error: read() === before ? new LostAnswer('No answer') : null }
  }
}

/** Wraps a call that goes on with a sign-in.
 * @example ask('sign-in', answeredSignIn(signIn, async () => signIn.password({ identifier, password })))
 */
export const answeredSignIn = (signIn: SignIn, call: ClerkCall): ClerkCall =>
  expectAnswer(call, () => signIn.firstFactorVerification)

/** Wraps a call that goes on with a sign-up.
 * @example ask('send', answeredSignUp(signUp, async () => signUp.verifications.sendEmailCode()))
 */
export const answeredSignUp = (signUp: SignUp, call: ClerkCall): ClerkCall =>
  expectAnswer(call, () => signUp.verifications.emailAddress)

/**
 * Opens Google, always with a sign-in or sign-up of its own.
 *
 * `signIn.sso()` goes on with the sign-in that is open, for example after a wrong password or a code. That one is
 * not meant for Google, so Clerk then sends nothing, and reports nothing either. This method of Clerk makes a new
 * one unless it is told to continue.
 * @param returnTo - Where Google sends people back to.
 * @example ask('google', openGoogle(clerk, 'sign-in', { returnTo: '/login/sso-callback', nextPath: '/home' }))
 */
export function openGoogle(
  clerk: ReturnType<typeof useClerk>,
  flow: AuthFlow,
  { returnTo, nextPath }: { returnTo: string; nextPath: string },
): ClerkCall {
  const read = (): unknown =>
    flow === 'sign-in'
      ? clerk.client?.signIn.firstFactorVerification
      : clerk.client?.signUp.verifications.externalAccount
  return expectAnswer(async () => {
    const attempt =
      flow === 'sign-in' ? clerk.client?.signIn : clerk.client?.signUp
    await attempt?.authenticateWithRedirect({
      strategy: 'oauth_google',
      redirectUrl: returnTo,
      redirectUrlComplete: nextPath,
    })
    return { error: null }
  }, read)
}

/**
 * Turns a finished sign-in or sign-up into a session, and leads on.
 * @param resource - Clerk's object of the finished sign-in or sign-up.
 * @param goOn - Gets the address of the next page, and whether the account has a task first.
 * @example ask('finish', finish(signIn, '/home', ({ url, hasTask }) => …))
 */
export function finish(
  resource: Pick<SignIn, 'finalize'>,
  nextPath: string,
  goOn: (next: { url: string; hasTask: boolean }) => void,
): ClerkCall {
  return async () => {
    let hasLedOn = false
    const { error } = await resource.finalize({
      navigate: ({ session, decorateUrl }) => {
        hasLedOn = true
        goOn({
          url: decorateUrl(nextPath),
          // For example a password that has to be changed.
          hasTask: Boolean(session?.currentTask),
        })
      },
    })
    return { error: error ?? (hasLedOn ? null : new LostAnswer('No answer')) }
  }
}
