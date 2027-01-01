/**
 * Account attachment contracts for the account-optional desktop editor (#216).
 *
 * The Settings preload and the main-process controller share these shapes.
 * They never carry credentials, cookie values or writing text.
 *
 * @module offline-account
 */
import { z } from 'zod'

/** Result of `signOutDevice()` in the main process: what a sign-out on this Mac ended with. */
export const SignOutResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('signed-out') }),
  z.object({
    status: z.literal('signed-out-residual'),
    code: z.literal('SIGNOUT_RESIDUAL_COOKIE'),
    cookieNames: z.array(z.string()),
    domains: z.array(z.string()),
  }),
  z.object({
    status: z.literal('flush-failed'),
    code: z.literal('SIGNOUT_FLUSH_FAILED'),
  }),
])
export type SignOutResult = z.infer<typeof SignOutResultSchema>

/**
 * `signed-out`: bound to an account, without its session. `other-account`: bound to one, signed in with another.
 * `account-deleted`: bound to an account that is gone, so another one can be connected.
 */
export type AccountState =
  | 'never-attached'
  | 'attached'
  | 'signed-out'
  | 'other-account'
  | 'account-deleted'

/**
 * Progress of a sign-in that Settings or an AI agent started: `in-progress` while the login window is
 * open, `unreachable` after `SIGNIN_PAGE_UNREACHABLE`, otherwise `idle`.
 */
export type SignInProgress = 'idle' | 'in-progress' | 'unreachable'

/** Result of asking main to start a sign-in: offline never opens the login window. */
export type SignInStartResult = { status: 'opened' } | { status: 'offline' }

/** What Settings ▸ Account renders. */
export interface AccountStatus {
  state: AccountState
  boundEmail: string | null
  /** The email of a different signed-in account (`other-account`), as the server knows it. */
  signedInEmail: string | null
  waitingCount: number
  /** "Needs a look" rows on the Sync details page; Settings shows the number when it is above 0. */
  needsALookCount: number
  lastSyncedAt: number | null
  /** The first-connect prompt; both actions must echo the prompt ID. */
  pendingConnect: { displayEmail: string; promptId: string } | null
  /** First-upload progress after Connect. */
  firstUpload: { state: 'uploading' | 'done'; count: number } | null
  /** The login window's progress, owned by main's sign-in coordinator. */
  signIn: SignInProgress
}
