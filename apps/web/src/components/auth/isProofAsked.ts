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
