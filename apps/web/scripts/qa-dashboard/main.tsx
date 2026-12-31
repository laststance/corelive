import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import RouteError from '@/app/error'
import GlobalError from '@/app/global-error'
import { LoginShell } from '@/components/login-shell/LoginShell'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/providers/ThemeProvider'
import '@/globals.css'

import { installHomeFixture } from './homeFixture'
import { installSignInWindow } from './signInWindow'

/** Views the fixture renders; the list is shared with `--help` in `qa-dashboard.ts`. */
const VIEWS = [
  'home',
  'skill-tree',
  'appearance',
  'sign-in-window',
  'error',
  'global-error',
] as const
type View = (typeof VIEWS)[number]

const parameters = new URLSearchParams(location.search)
const requested = parameters.get('view') ?? 'home'
const view: View | null = VIEWS.find((name) => name === requested) ?? null
const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const CRASH = new Error('A made-up failure for QA')

/** Shows an error page and counts its retries, so QA can see that the button works.
 * @example <ErrorPage />
 */
function ErrorPage() {
  const [, setRetries] = useState(0)
  const Page = view === 'global-error' ? GlobalError : RouteError
  return <Page error={CRASH} retry={() => setRetries((count) => count + 1)} />
}

if (view === 'sign-in-window') installSignInWindow(parameters)

createRoot(document.getElementById('root')!).render(
  <ThemeProvider attribute="data-theme" defaultTheme="system" enableSystem>
    <QueryClientProvider client={query}>
      {(view === 'home' || view === 'skill-tree' || view === 'appearance') &&
        installHomeFixture(parameters).element}
      {view === 'sign-in-window' && <LoginShell />}
      {(view === 'error' || view === 'global-error') && <ErrorPage />}
      {view === null && (
        <p role="alert">
          Unknown view "{requested}". Valid: {VIEWS.join(', ')}
        </p>
      )}
      <Toaster />
    </QueryClientProvider>
  </ThemeProvider>,
)
