declare global {
  interface Window {
    /** The script of Cloudflare, which Clerk loads when it needs the check. */
    turnstile?: { remove: (place: string) => void }
  }
}

/** What {@link useAsk} names as the one who is waited for, while the person has to prove that they are one. */
export const PROOF = 'proof'

/** Whether Clerk asks the person to prove that they are one. That takes as long as it takes.
 * @example isProofAsked() // => true while the check of Cloudflare stands in the form
 */
export function isProofAsked(): boolean {
  const inForm = document.getElementById('clerk-captcha')
  const inWindow = document.querySelector('#cl-modal-captcha-wrapper')
  return (
    (inForm?.offsetHeight ?? 0) > 0 ||
    (inWindow !== null && getComputedStyle(inWindow).visibility !== 'hidden')
  )
}

/** Takes the check out of the form for somebody who waits no longer, because Cloudflare refuses to put the next one
 * beside it. {@link useAsk} calls it before and after each press.
 * @example dropProof() // the next press gets a check of its own
 */
export function dropProof(): void {
  const inForm = document.getElementById('clerk-captcha')
  if (!inForm?.firstChild) return
  window.turnstile?.remove('#clerk-captcha')
  // Clerk has made room for it there.
  inForm.removeAttribute('style')
}
