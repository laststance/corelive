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
  isStoppedByChoice,
  NOT_CANCELLED,
} from './describeSignInError'

/** By then the browser is in front, and the window says what to do there. */
const BROWSER_OPENS_WITHIN_MS = 2_000

/** The Mac app forgets a started sign-in after this time, so a later answer cannot count. */
const SIGN_IN_ENDS_AFTER_MS = 10 * 60_000

/** The name of each step, for the title around the buttons. */
export type SignInStep = SignInState['name'] | 'stopped' | 'still-open'

/** Where the sign-in is, as far as this window can know. */
type SignInState =
  | { name: 'idle' }
  /** `isAgain` while the sign-in waits already, so that the window keeps its words and the focus. */
  | { name: 'opening'; isAgain: boolean }
  | { name: 'waiting'; endsAt: number }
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
  const startRef = useRef<HTMLButtonElement>(null)
  const attemptRef = useRef(0)
  const { user } = useUser()
  const stepName = user ? 'idle' : step.name
  const isStillOpen = step.name === 'failed' && step.reason === NOT_CANCELLED
  /** Somebody said no in the browser, which is no failure. */
  const isStopped = step.name === 'failed' && isStoppedByChoice(step.reason)
  /** The browser opens once more. The window goes on waiting, so its words and the focus stay. */
  const isOpeningAgain = !user && step.name === 'opening' && step.isAgain
  useCycleEffect(() => {
    if (isOpeningAgain) onStepChange?.('waiting')
    // A sign-in that is still open has not failed, and nothing in the window waits for it any more.
    else if (isStillOpen) onStepChange?.('still-open')
    else onStepChange?.(isStopped ? 'stopped' : stepName)
  }, [stepName, isStillOpen, isStopped, isOpeningAgain])

  useCycleEffect(() => {
    if (!isElectronEnvironment()) return

    const fail = (reason: unknown): void => {
      log.warn('[OAuth] The sign-in did not work:', reason)
      setStep({
        name: 'failed',
        reason: typeof reason === 'string' ? reason : 'Unknown',
      })
    }
    const unsubscribeError = window.electronAPI?.oauth?.onError?.((data) => {
      fail(data.error)
      // "Open browser again" leaves an older tab behind, and each tab has a sign-in of its own. A no in one of them
      // ends all, because the window says that the sign-in is stopped.
      if (typeof data.error === 'string' && isStoppedByChoice(data.error))
        void window.electronAPI?.oauth?.cancel?.()
    })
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
            () =>
              setStep({
                name: 'waiting',
                endsAt: Date.now() + SIGN_IN_ENDS_AFTER_MS,
              }),
            BROWSER_OPENS_WITHIN_MS,
          )
        : setTimeout(
            () => setStep({ name: 'failed', reason: 'expired' }),
            SIGN_IN_ENDS_AFTER_MS,
          )
    return (): void => clearTimeout(timer)
  }, [stepName])

  // The pressed button is gone, so its successor takes the focus.
  useCycleEffect(() => {
    if (document.activeElement !== document.body) return
    if (stepName === 'waiting') retryRef.current?.focus()
    if (stepName === 'failed') startRef.current?.focus()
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
      if (result?.success) return
      log.error('[OAuth] The browser did not open:', result?.error)
      fail(BROWSER_DID_NOT_OPEN)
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
        <p role="status" className="text-sm text-pretty">
          {/* The title of the window says it too, but nobody reads that out. */}
          <span className="sr-only">Finish in your browser.</span> This window
          closes when you are signed in. The sign-in stays open{' '}
          {step.name === 'waiting'
            ? `until ${new Date(step.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
            : 'for ten minutes'}
          .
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
            'mb-4 text-sm text-pretty',
            // Waiting on is no mistake, and neither is a no.
            isStillOpen || isStopped
              ? 'text-muted-foreground'
              : 'text-destructive',
          )}
        >
          {describeSignInError(step.reason)}
        </p>
      ) : null}
      <Button
        ref={startRef}
        type="button"
        autoFocus
        className="w-full"
        onClick={() => {
          if (!isOpening) void openBrowser()
        }}
        // A disabled button would lose the keyboard.
        aria-disabled={isOpening}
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
