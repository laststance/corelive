'use client'

import { useUser } from '@clerk/nextjs'
import {
  getLiveEditorSettingsAPI,
  isElectronEnvironment,
} from '@corelive/desktop-contract/client'
import { StageLabel } from '@corelive/live-editor/ui/StageLabel'
import Link from 'next/link'
import { useState, useTransition, type ReactNode } from 'react'

import {
  ElectronOAuthButtons,
  useShowElectronOAuth,
  type SignInStep,
} from '@/components/auth/ElectronOAuthButtons'
import { MessageCard } from '@/components/MessageCard'
import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useMounted } from '@/hooks/use-mounted'
import { MAC_DOWNLOAD_URL } from '@/lib/constants/macDownload'

import { LOGIN_RIBBON_LEVEL_FILLS } from './constants'

/**
 * Decorative "ribbon" — a theme-following ramp (rest → accent) standing in for
 * the year the returning user is picking back up. Each `level` indexes
 * {@link LOGIN_RIBBON_LEVEL_FILLS}, which mixes `--primary` into `--muted`, so
 * it is neutral on Default, cream → amber on Warm Cathedral and the family
 * accent on colored themes with no `--hm-*` dependency. Stable ids keep it from
 * ever reordering; it is purely decorative, so the row is `aria-hidden`.
 */
const HEATMAP_RIBBON_CELLS = [
  { id: 'dawn-a', level: 0 },
  { id: 'dawn-b', level: 1 },
  { id: 'morning-a', level: 1 },
  { id: 'morning-b', level: 2 },
  { id: 'midday-a', level: 2 },
  { id: 'midday-b', level: 3 },
  { id: 'afternoon-a', level: 3 },
  { id: 'afternoon-b', level: 4 },
  { id: 'dusk-a', level: 4 },
  { id: 'dusk-b', level: 3 },
] as const

/** After this time Clerk does not come any more. */
const LOADING_ENDS_AFTER_MS = 10_000
/** As long as on the sign-in page of the website. */
const LOADING_IS_SLOW_AFTER_MS = 3_000

/** Where the account is in the Mac app. Its parts stay on one line. */
const ACCOUNT_SETTINGS = 'Settings\u00a0▸\u00a0Account'

/** What the window says in each step. "Your year is waiting" is its voice: an invitation, never a demand. */
const SIGN_IN_TITLES: Record<SignInStep, string> = {
  idle: 'Your year is waiting',
  opening: 'Your year is waiting',
  waiting: 'Finish in your browser',
  failed: 'Sign-in did not work',
}

/**
 * The Electron login window's whole UI: a Clerk gate in front of the signed-out native-OAuth
 * front door. After sign-in the current main process closes the window
 * ({@link WindowManager.completeLogin}); a failed LiveEditor load reopens the signed-in recovery screen.
 * @returns
 * - A way to the Dashboard in a plain browser tab
 * - "Loading…" until Clerk resolves, for ten seconds at most
 * - The signed-out front door: native OAuth buttons, or how to update when a frozen preload lacks the oauth bridge
 * - Who is signed in, and how to connect this Mac
 * @example
 * <LoginShell />
 */
export const LoginShell = function LoginShell() {
  const isMounted = useMounted()
  const [step, setStep] = useState<SignInStep>('idle')
  const [isOpening, startOpening] = useTransition()
  const [openingError, setOpeningError] = useState<string | null>(null)
  const [hasRequestedOpen, setHasRequestedOpen] = useState(false)
  // Clerk auth gate: drives the signed-out front door vs the signed-in placeholder.
  const { isLoaded: isAuthLoaded, isSignedIn, user } = useUser()
  // Render-time skew guard (DT3/F4): decide the affordance by CAPABILITY, not a
  // call-time `?.` — a frozen preload from an older install may not expose the
  // oauth bridge at all, in which case the buttons would be dead.
  const canStartOAuth = useShowElectronOAuth()
  // Preload wiring is what makes this the login window; without it the page is
  // being viewed in a plain browser tab.
  const isLoginWindow = isMounted && isElectronEnvironment()
  const canOpenLiveEditor =
    isLoginWindow && typeof getLiveEditorSettingsAPI()?.show === 'function'

  /** Retries the existing native reveal path from the signed-in recovery screen without restarting sign-in.
   * @example openLiveEditor()
   */
  const openLiveEditor = (): void => {
    const api = getLiveEditorSettingsAPI()
    if (!api?.show) return
    setOpeningError(null)
    setHasRequestedOpen(true)
    startOpening(async () => {
      try {
        await api.show()
      } catch {
        setOpeningError(
          'LiveEditor did not open. Quit CoreLive and open it again. Your writing is safe.',
        )
      }
    })
  }

  // The server cannot know who is asking. The Mac app must not see the answer for a browser first.
  if (!isMounted) return <LoadingWindow />
  if (!isLoginWindow) {
    return (
      <MessageCard
        title="This page belongs to CoreLive for Mac"
        product="CoreLive"
        actions={
          <>
            <Button asChild>
              <Link href="/home">Go to Dashboard</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={MAC_DOWNLOAD_URL}>Get CoreLive for Mac</Link>
            </Button>
          </>
        }
      >
        <p>The app opens it to sign you in. In a browser, use the Dashboard.</p>
      </MessageCard>
    )
  }

  // Hold a calm loading state until Clerk resolves. A native OAuth sign-in
  // re-renders this in place — no reload.
  if (!isAuthLoaded) return <LoadingWindow />

  // A failed panel load keeps sign-in latched; manual recovery opens the panel without another auth handoff.
  if (isSignedIn) {
    const email = user?.emailAddresses[0]?.emailAddress
    return (
      <WindowFrame title="You are signed in">
        <div className="space-y-2 text-pretty text-sm text-muted-foreground">
          {email ? (
            <p className="wrap-anywhere text-foreground">{email}</p>
          ) : null}
          <p>
            Nothing is sent yet. To see your finished lines on CoreLive
            Dashboard, open {ACCOUNT_SETTINGS} in CoreLive and press Connect
            this Mac.
          </p>
          {email ? (
            <p>Not your address? Sign out in {ACCOUNT_SETTINGS}.</p>
          ) : null}
        </div>
        <div className="mt-6 space-y-2">
          {canOpenLiveEditor && (
            <Button
              type="button"
              autoFocus
              className="w-full"
              onClick={openLiveEditor}
              disabled={isOpening}
            >
              {isOpening ? 'Opening LiveEditor…' : 'Open LiveEditor'}
            </Button>
          )}
          {openingError && (
            <p role="alert" className="type-small text-pretty text-destructive">
              {openingError}
            </p>
          )}
          {hasRequestedOpen && !openingError && (
            <p
              role="status"
              className="type-small text-pretty text-muted-foreground"
            >
              LiveEditor should be open now. If you do not see it, quit CoreLive
              and open it again.
            </p>
          )}
        </div>
      </WindowFrame>
    )
  }

  if (!canStartOAuth)
    return (
      <WindowFrame title="Update CoreLive to sign in">
        {/* The preload of an old installation has no way to open the browser. */}
        <div role="alert" className="space-y-3 text-pretty text-sm">
          <p>
            This version of CoreLive is too old to sign in to CoreLive
            Dashboard.
          </p>
          <p>
            Choose Check for Updates in the CoreLive menu, then open this window
            again. It opens from {ACCOUNT_SETTINGS}. Your writing stays where it
            is.
          </p>
        </div>
      </WindowFrame>
    )

  return (
    <WindowFrame title={SIGN_IN_TITLES[step]}>
      {/* Later the window says what happens, so nobody has to read past the invitation. */}
      {step === 'waiting' || step === 'failed' ? null : (
        <p className="mb-6 text-pretty text-sm text-muted-foreground">
          Sign in to see your finished lines in the browser too. Your notes and
          files stay on this Mac, and CoreLive works without an account.
        </p>
      )}
      <ElectronOAuthButtons onStepChange={setStep} />
      {step === 'idle' ? (
        // Follows the theme and is no real data, so it does not use the colors of the days.
        <div className="mt-auto flex gap-1 pt-6" aria-hidden="true">
          {HEATMAP_RIBBON_CELLS.map((cell) => (
            <span
              key={cell.id}
              className="h-2.5 flex-1 rounded-[3px]"
              style={{ backgroundColor: LOGIN_RIBBON_LEVEL_FILLS[cell.level] }}
            />
          ))}
        </div>
      ) : null}
    </WindowFrame>
  )
}

/**
 * The frame of every state of the window: its name, a heading, and a strip at the top that moves it.
 * The window has no title bar, and the traffic lights stand in the strip.
 * @example <WindowFrame title="You are signed in">…</WindowFrame>
 */
function WindowFrame({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <main className="flex min-h-screen w-full flex-col bg-background px-6 pb-6">
      <div
        aria-hidden="true"
        className="h-10 shrink-0 [-webkit-app-region:drag]"
      />
      <p className="text-xs font-semibold text-muted-foreground">
        CoreLive <StageLabel />
      </p>
      <h1 className="mb-2 mt-3 text-balance text-2xl font-semibold leading-tight">
        {title}
      </h1>
      {children}
    </main>
  )
}

/** "Loading…", and after ten seconds what helps. The time limit of the Mac app ends when the page itself is there.
 * @example <LoadingWindow />
 */
function LoadingWindow() {
  const [stage, setStage] = useState<'loading' | 'slow' | 'failed'>('loading')
  useInitialEffect(() => {
    const slowTimer = setTimeout(
      () => setStage('slow'),
      LOADING_IS_SLOW_AFTER_MS,
    )
    const endTimer = setTimeout(() => setStage('failed'), LOADING_ENDS_AFTER_MS)
    return (): void => {
      clearTimeout(slowTimer)
      clearTimeout(endTimer)
    }
  })
  if (stage === 'failed')
    return (
      <WindowFrame title="Sign-in could not load">
        <div role="alert" className="space-y-6">
          <p className="text-pretty text-sm text-muted-foreground">
            Check your connection, then try again. You can keep writing in
            LiveEditor meanwhile.
          </p>
          <Button
            type="button"
            autoFocus
            className="w-full"
            onClick={() => window.location.reload()}
          >
            Try again
          </Button>
        </div>
      </WindowFrame>
    )
  return (
    <WindowFrame title="Loading…">
      <p
        role="status"
        className={
          stage === 'slow'
            ? 'mb-4 text-pretty text-sm text-muted-foreground'
            : 'sr-only'
        }
      >
        {stage === 'slow'
          ? 'This takes longer than usual. Check your connection.'
          : 'Sign-in is loading.'}
      </p>
      <span
        aria-hidden="true"
        className="block size-5 rounded-full border-2 border-border border-t-primary motion-safe:animate-spin"
      />
    </WindowFrame>
  )
}
