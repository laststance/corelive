import type { Metadata } from 'next'

import { AuthPage } from '@/components/auth/AuthPage'

export const metadata: Metadata = { title: 'Create account' }

/** `/sign-up`: the start page and the sign-in form link here.
 * @example
 * // https://www.corelive.app/sign-up
 */
export default function SignUpPage() {
  return <AuthPage flow="sign-up" />
}
