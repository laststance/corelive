/**
 * Guesses from the cookies whether somebody is signed in.
 *
 * Clerk leaves the time of the sign-in in `__client_uat` for scripts, and 0 after signing out. The error
 * pages stand outside the pages with an account, so that a wrong address loads no sign-in service.
 * The guess only chooses links; the Dashboard itself checks who opens it.
 * @param cookies - `document.cookie`.
 * @returns
 * - true when a sign-in has left its time
 * - false after signing out, and for whoever never signed in
 * @example mayBeSignedIn('__client_uat=1') // => true
 */
export function mayBeSignedIn(cookies: string): boolean {
  return /(?:^|; )__client_uat=[1-9]/.test(cookies)
}
