import type { Metadata } from 'next'

import { LoginShell } from '@/components/login-shell/LoginShell'

export const metadata: Metadata = { title: { absolute: 'Sign in | CoreLive' } }

/**
 * `/login-shell` — the page the Electron login window loads; a plain browser tab
 * only sees where it belongs.
 * @returns The login shell, which scrolls when somebody enlarges the text.
 * @example
 * // https://corelive.app/login-shell (loaded by WindowManager.createLoginWindow)
 */
const LoginShellPage = function LoginShellPage() {
  return <LoginShell />
}

export default LoginShellPage
