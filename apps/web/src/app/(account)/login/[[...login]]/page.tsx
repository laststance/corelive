import type { Metadata } from 'next'

import { AuthPage } from '@/components/auth/AuthPage'

export const metadata: Metadata = { title: 'Sign in' }

/** `/login`: the start page links here, and the proxy sends people here who are not signed in.
 * @example
 * // https://www.corelive.app/login?redirect_url=%2Fskill-tree
 */
export default function LoginPage() {
  return <AuthPage flow="sign-in" />
}
