'use client'

import { useUser } from '@clerk/nextjs'
import { isElectronEnvironment } from '@corelive/desktop-contract/client'
import { ExternalLink, Loader2 } from 'lucide-react'
import { useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { log } from '@/lib/logger'
import { cn } from '@/lib/utils'

import {
  BROWSER_DID_NOT_OPEN,
  describeSignInError,
  NOT_CANCELLED,
} from './describeSignInError'
import { SignInHelp } from './SignInHelp'

/** By then the browser is in front, and the window says what to do there. */
const BROWSER_OPENS_WITHIN_MS = 2_000

/** The Mac app forgets a started sign-in after this time, so a later answer cannot count. */
const SIGN_IN_ENDS_AFTER_MS = 10 * 60_000

/** Where the sign-in is, as far as this window can know. */
/** The name of each step, for the title around the buttons. */
export type SignInStep = SignInState['name']

type SignInState =
  | { name: 'idle' }
  /** `isAgain` while the sign-in waits already, so that the window keeps its words and the focus. */
  | { name: 'opening'; isAgain: boolean }
  | { name: 'waiting' }
  | { name: 'failed'; reason: string }

/**
 * Starts the sign-in in the browser and stays useful until it is done.
 *
 * Google refuses to sign in inside of an app, so the Mac app opens the browser. The answer comes back
 * as a `corelive://` link, Clerk reports the person, and the window closes. A closed tab reports nothing,
 * so after two seconds the window offers to open the browser again. {@link LoginShell} renders it.
 * @returns The button, and a line that says what happens or what went wrong.
 * @param onStepChange - Told about each step, so that the title of the window can follow it.
 * @example <ElectronOAuthButtons onStepChange={setStep} />
 */
export const ElectronOAuthButtons = function ElectronOAuthButtons({
  onStepChange,
}: {
  onStepChange?: (step: SignInStep) => void
}) {
  const [step, setStep] = useState<SignInState>({ name: 'idle' })
  const retryRef = useRef<HTMLButtonElement>(null)
  const attemptRef = useRef(0)
  const { user } = useUser()
  const stepName = user ? 'idle' : step.name
  const isStillOpen = step.name === 'failed' && step.reason === NOT_CANCELLED
  /** The browser opens once more. The window goes on waiting, so its words and the focus stay. */
  const isOpeningAgain = !user && step.name === 'opening' && step.isAgain
  useCycleEffect(() => {
    // A sign-in that is still open has not failed.
    onStepChange?.(isStillOpen || isOpeningAgain ? 'waiting' : stepName)
  }, [stepName, isStillOpen, isOpeningAgain])

  useCycleEffect(() => {
    if (!isElectronEnvironment()) return

    const fail = (reason: unknown): void =>
      setStep({
        name: 'failed',
        reason: typeof reason === 'string' ? reason : 'Unknown',
      })
    const unsubscribeError = window.electronAPI?.oauth?.onError?.((data) =>
      fail(data.error),
    )
    // The provider of the session reports a refused ticket with this event.
    const handleSessionError = (event: Event): void =>
      fail(event instanceof CustomEvent ? event.detail : undefined)
    window.addEventListener('electron-oauth-error', handleSessionError)

    return (): void => {
      unsubscribeError?.()
      window.removeEventListener('electron-oauth-error', handleSessionError)
    }
  }, [])

  useCycleEffect(() => {
    if (stepName !== 'opening' && stepName !== 'waiting') return
    const timer =
      stepName === 'opening'
        ? setTimeout(
            () => setStep({ name: 'waiting' }),
            BROWSER_OPENS_WITHIN_MS,
          )
        : setTimeout(
            () => setStep({ name: 'failed', reason: 'expired' }),
            SIGN_IN_ENDS_AFTER_MS,
          )
    return (): void => clearTimeout(timer)
  }, [stepName])

  // The pressed button is gone or disabled, so its successor takes the focus.
  useCycleEffect(() => {
    if (stepName === 'waiting' && document.activeElement === document.body)
      retryRef.current?.focus()
  }, [stepName])

  const openBrowser = async (): Promise<void> => {
    attemptRef.current += 1
    const attempt = attemptRef.current
    // A slow answer to an older press says nothing about the sign-in that is under way now.
    const fail = (reason: string): void => {
      if (attempt === attemptRef.current) setStep({ name: 'failed', reason })
    }
    setStep((current) => ({
      name: 'opening',
      isAgain: current.name === 'waiting',
    }))
    try {
      const result = await window.electronAPI?.oauth?.start('google')
      if (!result?.success) fail(result?.error ?? BROWSER_DID_NOT_OPEN)
    } catch (error) {
      log.error('[OAuth] The browser did not open:', error)
      fail(BROWSER_DID_NOT_OPEN)
    }
  }

  /** Forgets the sign-in here and in the Mac app, so the open browser tab cannot finish it any more. */
  const cancel = async (): Promise<void> => {
    attemptRef.current += 1
    const attempt = attemptRef.current
    setStep({ name: 'idle' })
    let isForgotten = false
    try {
      isForgotten = (await window.electronAPI?.oauth?.cancel?.()) === true
    } catch (error) {
      log.error('[OAuth] The sign-in could not be cancelled:', error)
    }
    if (!isForgotten && attempt === attemptRef.current)
      setStep({ name: 'failed', reason: NOT_CANCELLED })
  }
  const handleEscape = useEffectEvent(() => void cancel())
  useCycleEffect(() => {
    if (stepName !== 'waiting' && !isOpeningAgain) return
    const cancelOnEscape = ({ key }: KeyboardEvent): void => {
      if (key === 'Escape') handleEscape()
    }
    window.addEventListener('keydown', cancelOnEscape)
    return (): void => window.removeEventListener('keydown', cancelOnEscape)
  }, [stepName, isOpeningAgain])

  if (stepName === 'waiting' || isOpeningAgain)
    return (
      <div className="space-y-3">
        <p role="status" className="text-pretty text-sm">
          {/* The title of the window says it too, but nobody reads that out. */}
          <span className="sr-only">Finish in your browser.</span> This window
          closes when you are signed in. The sign-in stays open for ten minutes.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            ref={retryRef}
            type="button"
            variant="outline"
            className="flex-1 px-2"
            aria-disabled={isOpeningAgain}
            onClick={() => {
              if (!isOpeningAgain) void openBrowser()
            }}
          >
            {isOpeningAgain ? 'Opening browser…' : 'Open browser again'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="px-3"
            onClick={() => void cancel()}
          >
            Cancel
          </Button>
        </div>
        <div className="type-small pt-2 text-muted-foreground">
          <SignInHelp topic="window" />
        </div>
      </div>
    )

  const isOpening = stepName === 'opening'
  const hasFailed = step.name === 'failed' && !user
  return (
    <div className="space-y-2">
      {hasFailed ? (
        <p
          role="alert"
          className={cn(
            'mb-6 text-pretty text-sm',
            // Waiting on is no mistake.
            step.reason === NOT_CANCELLED
              ? 'text-muted-foreground'
              : 'text-destructive',
          )}
        >
          {describeSignInError(step.reason)}
        </p>
      ) : null}
      <Button
        type="button"
        autoFocus
        className="w-full"
        onClick={() => void openBrowser()}
        disabled={isOpening}
        aria-busy={isOpening}
      >
        {isOpening ? (
          <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />
        ) : (
          <ExternalLink aria-hidden="true" />
        )}
        {isOpening ? 'Opening browser…' : 'Continue in your browser'}
      </Button>
      <p role="status" className="sr-only">
        {isOpening ? 'Your browser opens.' : null}
      </p>
      {hasFailed ? (
        <div className="type-small pt-2 text-muted-foreground">
          <SignInHelp topic="window" />
        </div>
      ) : (
        <p className="type-small text-pretty text-muted-foreground">
          It opens Google. You can make a new account there too. To use a
          password, sign in at corelive.app in your browser first.
        </p>
      )}
    </div>
  )
}

/**
 * Store for Electron OAuth availability detection.
 * Uses useSyncExternalStore for SSR-safe hydration.
 *
 * The subscribe function triggers a callback after mount to force React
 * to re-read the snapshot. This is necessary because:
 * 1. SSR returns false (no window.electronAPI on server)
 * 2. Client hydration needs to re-check after mount
 * 3. Without this, React won't re-read the snapshot after hydration
 */
function subscribeToElectronOAuth(callback: () => void): () => void {
  // Schedule a microtask to notify React after hydration completes
  // This forces React to re-read the snapshot on the client
  if (typeof window !== 'undefined') {
    queueMicrotask(callback)
  }
  return (): void => {}
}

function getElectronOAuthSnapshot(): boolean {
  if (typeof window === 'undefined') return false
  return isElectronEnvironment() && !!window.electronAPI?.oauth
}

function getServerSnapshot(): boolean {
  return false // SSR always returns false
}

/**
 * Hook to check if we should show Electron OAuth buttons.
 * Uses useSyncExternalStore for SSR-safe hydration.
 *
 * @returns true if running in Electron and OAuth API is available
 */
export function useShowElectronOAuth(): boolean {
  return useSyncExternalStore(
    subscribeToElectronOAuth,
    getElectronOAuthSnapshot,
    getServerSnapshot,
  )
}
