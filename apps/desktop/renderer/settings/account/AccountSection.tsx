import type { SignOutResult } from '@corelive/desktop-contract/offline-account'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { ChevronRight } from 'lucide-react'
import { useRef, useState, type ReactNode, type RefObject } from 'react'

import { useSettingsSectionVisible } from '../SettingsNavigation'
import { useSettings } from '../SettingsProvider'
import { SettingsSection } from '../SettingsSection'

import { formatRelativeTime, keepsPhrase, needsALookLabel } from './accountCopy'
import { MiddleTruncate } from './MiddleTruncate'

/** What the section shows on top of the account state while an action runs or reports back. */
type Ui =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'confirm-signout' }
  | { kind: 'signing-out' }
  | { kind: 'signed-out' }
  | { kind: 'residual' }
  | { kind: 'clearing' }
  | { kind: 'flush-failed' }
  | { kind: 'offline' }
  | { kind: 'failed' }

/** Where focus should land once the next render has the target mounted (DA14). */
type FocusTarget = 'heading' | 'sign-in' | 'sign-out' | 'cancel'

/** Refreshes the CHECKED line every half minute without a re-fetch. */
const CLOCK_TICK_MS = 30_000

/** Notes about a finished sign-out; an attached account never carries them. */
const SIGN_OUT_NOTES: ReadonlySet<Ui['kind']> = new Set([
  'signed-out',
  'residual',
  'clearing',
])

/** Props of {@link AccountSection}. */
interface AccountSectionProps {
  /** Opens the Sync details page inside this window. */
  onOpenSyncDetails: () => void
  /** The Account `<h2>`; the page also focuses it when coming back from Sync details. */
  headingRef: RefObject<HTMLHeadingElement | null>
}

/**
 * Settings ▸ Account, the last section (#216 DA1, DA3-DA6, DX6, DX7).
 *
 * Shows one of five states (never attached, attached, bound but signed out, a different account
 * signed in, bound to a deleted account) with exactly one primary action each, plus the first-connect prompt and progress,
 * the inline sign-out confirm, and the sign-in offline / in-progress / unreachable notes. Main
 * owns every decision (`window.settingsAPI.account.*`); this component only renders the account
 * status from {@link useSettings} and reports the user's choices. Mounted by
 * {@link ElectronSettingsPage}.
 *
 * @param onOpenSyncDetails - Switches the window to the Sync details page.
 * @param headingRef - Ref to the section heading, for focus returns.
 * @example <AccountSection onOpenSyncDetails={open} headingRef={ref} />
 */
export function AccountSection({
  onOpenSyncDetails,
  headingRef,
}: AccountSectionProps) {
  const { api, snapshot, refresh } = useSettings()
  const visible = useSettingsSectionVisible('Account')
  const account = snapshot.account
  const [ui, setUi] = useState<Ui>({ kind: 'idle' })
  const [now, setNow] = useState(() => Date.now())
  // Keep the displayed line for this visit after main clears its pending notice.
  const [uploadDone, setUploadDone] = useState<number | null>(null)
  const uploadAcknowledgement = useRef<{ count: number } | null>(null)
  const signInRef = useRef<HTMLButtonElement>(null)
  const signOutRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const previousSignIn = useRef(account.signIn)

  // A sign-in that re-attached this Mac retires the sign-out notes for good; main pushes the state.
  if (account.state === 'attached' && SIGN_OUT_NOTES.has(ui.kind))
    setUi({ kind: 'idle' })

  useCycleEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
    return (): void => clearInterval(timer)
  }, [])

  useCycleEffect(() => api.onHidden(() => setUploadDone(null)), [api])

  const uploadCount =
    account.firstUpload?.state === 'done' ? account.firstUpload.count : null
  const showAccountStatus =
    visible &&
    account.state === 'attached' &&
    !account.pendingConnect &&
    account.signIn !== 'in-progress'
  useCycleEffect(() => {
    // A stale snapshot can outlive a window hide while main broadcasts the acknowledgement.
    if (uploadCount === null) uploadAcknowledgement.current = null
    else if (
      showAccountStatus &&
      uploadAcknowledgement.current?.count !== uploadCount
    ) {
      if (uploadDone !== uploadCount) {
        setUploadDone(uploadCount)
        return
      }
      // The completion line is now in the visible Account pane.
      const attempt = { count: uploadCount }
      uploadAcknowledgement.current = attempt
      void api.account.acknowledgeFirstUpload().catch(() => {
        // Retry on the next visible visit. A late failure cannot clear a newer request.
        if (uploadAcknowledgement.current === attempt)
          uploadAcknowledgement.current = null
      })
    }
  }, [api, showAccountStatus, uploadCount, uploadDone])

  // Focus returns (DA14): after the login window closes -> heading; after sign-out -> Sign in.
  useCycleEffect(() => {
    const was = previousSignIn.current
    previousSignIn.current = account.signIn
    // An agent can have started that sign-in, while somebody types in the search.
    const isTyping = document.activeElement?.matches('input, textarea') ?? false
    if (
      was === 'in-progress' &&
      account.signIn !== 'in-progress' &&
      !(visible && isTyping)
    )
      pendingFocus.current ??= 'heading'
    const want = pendingFocus.current
    // Keep the request until Account is visible and its target can take focus.
    if (!visible || !want) return
    const target = {
      heading: headingRef.current,
      'sign-in': signInRef.current,
      'sign-out': signOutRef.current,
      cancel: cancelRef.current,
    }[want]
    if (target) {
      target.focus()
      if (document.activeElement === target) pendingFocus.current = null
    }
  })

  /** Re-reads the status after an action; a failed read keeps the last one. */
  const reread = async (): Promise<void> => {
    await refresh().catch(() => undefined)
  }

  /** Folds a sign-out result into the notice and the focus target (DA5, DX6). */
  const applySignOut = (result: SignOutResult): void => {
    if (result.status === 'flush-failed') {
      setUi({ kind: 'flush-failed' })
      pendingFocus.current = 'sign-out'
      return
    }
    setUploadDone(null)
    setUi({ kind: result.status === 'signed-out' ? 'signed-out' : 'residual' })
    pendingFocus.current = 'sign-in'
  }

  /**
   * Runs one account action; a rejected IPC call lands on `fallback` instead of a stuck busy state.
   * @param action - The action body.
   * @param fallback - What to show after a rejection (a plain failure unless a retry must stay offered).
   */
  const guarded = async (
    action: () => Promise<void>,
    fallback: Ui = { kind: 'failed' },
  ): Promise<void> => {
    try {
      await action()
    } catch {
      setUi(fallback)
      await reread()
    }
  }

  const signIn = async (): Promise<void> =>
    guarded(async () => {
      setUi({ kind: 'busy' })
      const result = await api.account.signIn()
      setUi(
        result.status === 'offline' ? { kind: 'offline' } : { kind: 'idle' },
      )
      await reread()
    })
  const cancelSignIn = async (): Promise<void> =>
    guarded(async () => {
      await api.account.cancelSignIn()
      await reread()
    })
  const connect = async (promptId: string): Promise<void> =>
    guarded(async () => {
      setUi({ kind: 'busy' })
      await api.account.connect(promptId)
      setUi({ kind: 'idle' })
      await reread()
    })
  const notNow = async (promptId: string): Promise<void> =>
    guarded(async () => {
      setUi({ kind: 'busy' })
      const result = await api.account.notNow(promptId)
      await reread()
      if (result.status === 'flush-failed') applySignOut(result)
      else setUi({ kind: 'idle' })
    })
  const confirmSignOut = async (): Promise<void> =>
    guarded(async () => {
      setUi({ kind: 'signing-out' })
      const result = await api.account.signOut()
      await reread()
      applySignOut(result)
    })
  const clearAgain = async (): Promise<void> =>
    guarded(
      async () => {
        setUi({ kind: 'clearing' })
        const result = await api.account.clearAgain()
        applySignOut(result)
      },
      // The journal is still set, so Clear again must stay offered.
      { kind: 'residual' },
    )
  const openConfirm = (): void => {
    setUi({ kind: 'confirm-signout' })
    pendingFocus.current = 'cancel'
  }
  const closeConfirm = (): void => {
    setUi({ kind: 'idle' })
    pendingFocus.current = 'sign-out'
  }

  const email = account.boundEmail ?? 'your account'
  // Sign-in waits while a sign-out or Clear again is still ending the session.
  const working =
    ui.kind === 'busy' || ui.kind === 'signing-out' || ui.kind === 'clearing'
  const signInLabel = account.signIn === 'unreachable' ? 'Try again' : 'Sign in'

  const signInButton = (
    <Button
      ref={signInRef}
      data-primary="true"
      disabled={working}
      onClick={() => void signIn()}
    >
      {signInLabel}
    </Button>
  )
  const openDashboardButton = (
    <Button
      data-primary="true"
      onClick={() =>
        void guarded(async () => {
          await api.account.openDashboard()
        })
      }
    >
      Open CoreLive Dashboard
    </Button>
  )
  const signOutButton = (primary: boolean) => (
    <Button
      ref={signOutRef}
      variant={primary ? 'default' : 'outline'}
      data-primary={primary ? 'true' : undefined}
      onClick={openConfirm}
    >
      Sign out
    </Button>
  )

  // The sign-out confirm and its running state replace the action row (DA5).
  const confirmRow =
    ui.kind === 'signing-out' ? (
      // Same row wrapper as the other actions, so the Sync details link stays on its own line.
      <div className="flex flex-wrap gap-2">
        <Button disabled>Signing out…</Button>
      </div>
    ) : ui.kind === 'confirm-signout' ? (
      <div
        role="group"
        aria-label="Confirm sign out"
        className="space-y-3"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            closeConfirm()
          }
        }}
      >
        <p>Sign out? Your writing stays on this Mac.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void confirmSignOut()}>Sign out</Button>
          <Button ref={cancelRef} variant="outline" onClick={closeConfirm}>
            Cancel
          </Button>
        </div>
      </div>
    ) : null

  /** B's status line: upload progress, the one-time completion, or the checked line (C22). */
  const statusLine = ((): string => {
    const upload = account.firstUpload
    if (upload?.state === 'uploading' && upload.count > 0)
      return `Sending ${keepsPhrase(upload.count)} to CoreLive Dashboard…`
    if (uploadDone !== null && uploadDone > 0)
      return `${keepsPhrase(uploadDone)} ${uploadDone === 1 ? 'is' : 'are'} on CoreLive Dashboard`
    const checked =
      account.lastSyncedAt === null
        ? null
        : formatRelativeTime(account.lastSyncedAt, now)
    if (account.waitingCount > 0)
      return `${keepsPhrase(account.waitingCount)} waiting to send${checked ? ` · checked ${checked}` : ''}`
    return checked ? `Up to date · checked ${checked}` : 'Up to date'
  })()

  let body: React.ReactNode
  const pending = account.pendingConnect
  if (pending && account.signIn !== 'in-progress') {
    // DA4: nothing is bound or sent until Connect this Mac.
    body = (
      <>
        <p>
          Connect this Mac to{' '}
          <MiddleTruncate text={pending.displayEmail || 'your account'} />? Your
          finished lines and categories will appear on CoreLive Dashboard. Your
          notes stay on this Mac.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            data-primary="true"
            disabled={working}
            onClick={() => void connect(pending.promptId)}
          >
            Connect this Mac
          </Button>
          <Button
            variant="outline"
            disabled={working}
            onClick={() => void notNow(pending.promptId)}
          >
            Not now
          </Button>
        </div>
      </>
    )
  } else if (account.signIn === 'in-progress') {
    body = (
      <>
        <p role="status">Finishing sign-in in the other window…</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void cancelSignIn()}>
            Cancel
          </Button>
        </div>
      </>
    )
  } else if (account.state === 'attached') {
    body = (
      <>
        <p className="font-medium">
          <MiddleTruncate text={email} />
        </p>
        <p className="type-small leading-5 text-muted-foreground">
          {statusLine}
        </p>
        {confirmRow ?? (
          <div className="flex flex-wrap gap-2">
            {openDashboardButton}
            {signOutButton(false)}
          </div>
        )}
      </>
    )
  } else if (account.state === 'other-account') {
    body = (
      <>
        <p>
          This Mac syncs with <MiddleTruncate text={email} />. You&apos;re
          signed in as{' '}
          <MiddleTruncate text={account.signedInEmail ?? 'another account'} />.
        </p>
        {confirmRow ?? (
          <div className="flex flex-wrap gap-2">{signOutButton(true)}</div>
        )}
      </>
    )
  } else if (account.state === 'account-deleted') {
    body = (
      <>
        <p>
          {account.boundEmail === null ? (
            'Your account'
          ) : (
            <>
              The account <MiddleTruncate text={account.boundEmail} />
            </>
          )}{' '}
          was deleted. Your notes and finished lines are still on this Mac. Sign
          in with any account to use CoreLive Dashboard again.
        </p>
        <div className="flex flex-wrap gap-2">{signInButton}</div>
      </>
    )
  } else if (account.state === 'signed-out') {
    body = (
      <>
        <p>
          You are signed out of <MiddleTruncate text={email} />. Sign in to sync
          again. Your writing stays on this Mac.
        </p>
        <div className="flex flex-wrap gap-2">{signInButton}</div>
      </>
    )
  } else {
    body = (
      <>
        <p>
          CoreLive works without an account. Sign in to see your finished lines
          on CoreLive Dashboard too. Your notes stay on this Mac.
        </p>
        <div className="flex flex-wrap gap-2">{signInButton}</div>
      </>
    )
  }

  const lookCount = account.needsALookCount
  return (
    <SettingsSection
      label="Account"
      about="For CoreLive Dashboard, the website that shows your finished lines."
      setting="account"
      headingRef={headingRef}
    >
      <div className="space-y-3">
        <SignOutNotes ui={ui} onClearAgain={() => void clearAgain()} />
        {ui.kind === 'flush-failed' && (
          <div role="alert" className="space-y-2">
            <p className="text-destructive">
              You are still signed in, because LiveEditor could not save your
              writing. Try again, or copy it in LiveEditor first.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void confirmSignOut()}
              >
                Try again
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void api.liveEditor.show()}
              >
                Open LiveEditor
              </Button>
            </div>
          </div>
        )}
        {ui.kind === 'failed' && (
          <p role="alert" className="type-small text-destructive">
            That did not work. Your writing is saved on this Mac. Please try
            again.
          </p>
        )}
        {ui.kind === 'offline' && (
          <p role="alert" className="type-small text-destructive">
            Sign-in needs an internet connection. Your writing is saved on this
            Mac.
          </p>
        )}
        {account.signIn === 'unreachable' && (
          <p role="alert" className="type-small text-destructive">
            Could not reach the sign-in page. Your writing is saved on this Mac.
          </p>
        )}
        {body}
        {/* A Mac without an account has nothing to sync. */}
        {(account.state !== 'never-attached' || lookCount > 0) && (
          <div data-setting="sync-details">
            <Button
              variant="link"
              size="sm"
              className="h-auto gap-1 p-0 has-[>svg]:px-0"
              onClick={onOpenSyncDetails}
            >
              {lookCount > 0 ? needsALookLabel(lookCount) : 'Sync details'}
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </SettingsSection>
  )
}

/**
 * The notes a finished sign-out leaves above the account state (DA5, DX6).
 *
 * Rendered by {@link AccountSection}; it retires them (back to idle) once the Mac is attached again.
 *
 * @param ui - The section's current action state; only the sign-out note kinds render anything.
 * @param onClearAgain - Reruns the session end after a residual result.
 * @returns The plain success line, the cleanup note with Clear again, or null.
 * @example <SignOutNotes ui={{ kind: 'residual' }} onClearAgain={clearAgain} />
 */
function SignOutNotes({
  ui,
  onClearAgain,
}: {
  ui: Ui
  onClearAgain: () => void
}): ReactNode {
  if (ui.kind === 'signed-out')
    return (
      <p role="status" className="type-small text-muted-foreground">
        Signed out. Your writing is still here.
      </p>
    )
  if (ui.kind !== 'residual' && ui.kind !== 'clearing') return null
  const clearing = ui.kind === 'clearing'
  return (
    <div role="status" className="space-y-2">
      <p className="type-small text-muted-foreground">
        Signed out. Some sign-in data could not be cleared from this Mac.
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={clearing}
        onClick={onClearAgain}
      >
        {clearing ? 'Clearing…' : 'Clear again'}
      </Button>
    </div>
  )
}
