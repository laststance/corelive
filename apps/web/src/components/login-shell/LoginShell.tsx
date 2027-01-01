'use client'

import { useUser } from '@clerk/nextjs'
import {
  getLiveEditorSettingsAPI,
  isElectronEnvironment,
} from '@corelive/desktop-contract/client'
import { StageLabel } from '@corelive/live-editor/ui/StageLabel'
import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'

import { AuthNotice } from '@/components/auth/AuthNotice'
import {
  ElectronOAuthButtons,
  useShowElectronOAuth,
  type SignInStep,
} from '@/components/auth/ElectronOAuthButtons'
import { HelpAnswers, WINDOW_HELP_TITLE } from '@/components/auth/SignInHelp'
import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useMounted } from '@/hooks/use-mounted'
import { MAC_DOWNLOAD_URL } from '@/lib/constants/macDownload'

import { LOGIN_RIBBON_LEVEL_FILLS } from './constants'

/**
 * The ribbon that runs while the window waits for the browser: a theme-following ramp (rest → accent). Each
 * `level` indexes {@link LOGIN_RIBBON_LEVEL_FILLS}, which mixes `--primary` into `--muted`, so it is neutral on
 * Default, cream → amber on Warm Cathedral and the family accent on colored themes with no `--hm-*` dependency.
 * Stable ids keep it from ever reordering. The words beside it say the same, so the row is `aria-hidden`.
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

/** What the window says in each step. The first one names what the window is for. */
const SIGN_IN_TITLES: Record<SignInStep, string> = {
  idle: 'Sign in to CoreLive Dashboard',
  opening: 'Sign in to CoreLive Dashboard',
  waiting: 'Finish in your browser',
  'still-open': 'Finish in your browser',
  failed: 'Sign-in did not work',
  stopped: 'Sign-in stopped',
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
      <AuthNotice
        title="This page belongs to CoreLive for Mac"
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
      </AuthNotice>
    )
  }

  // Hold a calm loading state until Clerk resolves. A native OAuth sign-in
  // re-renders this in place — no reload.
  if (!isAuthLoaded) return <LoadingWindow />

  // A failed panel load keeps sign-in latched; manual recovery opens the panel without another auth handoff.
  if (isSignedIn) {
    const email = user?.emailAddresses[0]?.emailAddress
    return (
      <WindowFrame title="You are signed in" hasHelp={false}>
        <div className="space-y-2 text-pretty text-sm text-muted-foreground">
          {email ? (
            <p className="wrap-anywhere text-foreground">{email}</p>
          ) : null}
          <p>
            To see your finished lines on CoreLive Dashboard, connect this Mac
            in {ACCOUNT_SETTINGS}. Nothing is sent before that. A Mac that was
            connected before goes on by itself.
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
      <WindowFrame title="Update CoreLive to sign in" hasHelp={false}>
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
        <LeaveButton>Not now</LeaveButton>
      </WindowFrame>
    )

  const isWaiting = step === 'waiting'
  return (
    // While it waits, Escape cancels the sign-in; see the buttons.
    <WindowFrame title={SIGN_IN_TITLES[step]} closesOnEscape={!isWaiting}>
      {/* Later the window says what happens, so nobody has to read past the beginning. */}
      {step === 'idle' || step === 'opening' ? (
        <p className="mb-4 text-pretty text-sm text-muted-foreground">
          See your finished lines in the browser too. Sign in or create an
          account there. CoreLive works without an account.
        </p>
      ) : null}
      {isWaiting ? <WaitingRibbon /> : null}
      <ElectronOAuthButtons onStepChange={setStep} />
      {isWaiting ? null : <LeaveButton>Not now</LeaveButton>}
    </WindowFrame>
  )
}

/** Runs while the window listens for the browser, because nothing else in it moves.
 * @example <WaitingRibbon />
 */
function WaitingRibbon() {
  return (
    <div className="mb-4 flex gap-1" aria-hidden="true">
      {HEATMAP_RIBBON_CELLS.map((cell, index) => (
        <span
          key={cell.id}
          className="h-2.5 flex-1 rounded-[3px] motion-safe:animate-pulse"
          style={{
            backgroundColor: LOGIN_RIBBON_LEVEL_FILLS[cell.level],
            animationDelay: `${index * 120}ms`,
          }}
        />
      ))}
    </div>
  )
}

/** Closes the window of the Mac app. A browser that opens in this moment cannot sign anybody in any more.
 * @example leaveWindow()
 */
function leaveWindow(): void {
  void window.electronAPI?.oauth?.cancel?.()
  window.close()
}

/** The way out of the window. The account is a choice, so it always stands there.
 * @example <LeaveButton>Not now</LeaveButton>
 */
function LeaveButton({ children }: { children: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="mt-2 w-full shrink-0"
      onClick={leaveWindow}
    >
      {children}
    </Button>
  )
}

/**
 * The frame of every state of the window: a strip at the top that moves it, a heading, and the way to help.
 *
 * The window has no title bar, and the traffic lights stand in the strip, so the strip never scrolls away. The
 * window is low. So the help takes all of it for a while, and the state behind it stays as it is.
 * @param hasHelp - Whether the help fits. Its answers are about the button that opens the browser.
 * @param closesOnEscape - Whether Escape closes the window. It always closes the help first.
 * @example <WindowFrame title="You are signed in">…</WindowFrame>
 */
function WindowFrame({
  title,
  hasHelp = true,
  closesOnEscape = true,
  children,
}: {
  title: string
  hasHelp?: boolean
  closesOnEscape?: boolean
  children: ReactNode
}) {
  const [hasOpenedHelp, setHasOpenedHelp] = useState(false)
  // The window goes on behind the help, and news such as "You are signed in" come before it.
  const isHelpOpen = hasHelp && hasOpenedHelp
  const helpRef = useRef<HTMLButtonElement>(null)
  const closeHelp = (): void => {
    // The button is hidden until the help is gone.
    flushSync(() => setHasOpenedHelp(false))
    helpRef.current?.focus()
  }
  const handleEscape = useEffectEvent((event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    if (isHelpOpen) {
      // The state behind the help hears Escape too, and would cancel.
      event.stopImmediatePropagation()
      closeHelp()
    } else if (closesOnEscape) leaveWindow()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent): void => {
      handleEscape(event)
    }
    window.addEventListener('keydown', listen, true)
    return (): void => window.removeEventListener('keydown', listen, true)
  }, [])

  return (
    <main className="flex h-screen w-full flex-col bg-background">
      {/* The name stands beside the traffic lights, as the title of a window of macOS does. */}
      <p className="type-small flex h-10 shrink-0 items-center justify-center font-semibold [-webkit-app-region:drag]">
        <span>
          CoreLive <StageLabel />
        </span>
      </p>
      {/* Somebody who enlarges the text has to scroll. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4">
        <div hidden={isHelpOpen}>
          <h1 className="type-h3 mb-2 text-balance leading-6">{title}</h1>
          {children}
          {hasHelp ? (
            <button
              ref={helpRef}
              type="button"
              onClick={() => setHasOpenedHelp(true)}
              className="type-small pointer-coarse:min-h-11 mt-4 inline-flex items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {WINDOW_HELP_TITLE}
            </button>
          ) : null}
        </div>
        {isHelpOpen ? (
          <div className="type-small text-muted-foreground">
            {/* It stays in sight while somebody reads on. */}
            <div className="sticky top-0 bg-background pb-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                autoFocus
                className="-ml-3 text-foreground"
                onClick={closeHelp}
              >
                <ChevronLeft aria-hidden="true" />
                Back
              </Button>
            </div>
            <h1 className="type-h3 mb-2 leading-6 text-foreground">
              {WINDOW_HELP_TITLE}
            </h1>
            <HelpAnswers topic="window" />
          </div>
        ) : null}
      </div>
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
        <div role="alert" className="space-y-4">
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
          <LeaveButton>Close</LeaveButton>
        </div>
      </WindowFrame>
    )
  return (
    <WindowFrame title="Loading…" hasHelp={false}>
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
      <LeaveButton>Not now</LeaveButton>
    </WindowFrame>
  )
}
