import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import type { CompletionRange } from '@corelive/desktop-contract/completion-history'
import type {
  AccountState,
  AccountStatus,
  SignOutResult,
} from '@corelive/desktop-contract/offline-account'
import type {
  FinishedDayQuery,
  FinishedYearQuery,
  OfflineRecoveryPreview,
} from '@corelive/desktop-contract/offline-editor-api'
import type { CompletionSyncTransport } from '@corelive/desktop-contract/offline-sync'
import {
  DEVICE_OWNER_ID,
  WorkspaceCommandSchema,
  type DeviceRegistry,
  type OfflineCommandResult,
  type OfflineEditorSnapshot,
  type OfflineSyncStatus,
  type UnsavedDraft,
} from '@corelive/desktop-contract/offline-workspace-v2'

import {
  McpAccountError,
  mcpAccountFailure,
  type McpAccountBinding,
  type McpAccountWork,
} from '../mcp/historyAuthority'

import type { McpAccountClient } from './createSyncTransport'
import { migrateWorkspaceV1 } from './migrateWorkspaceV1'
import { OfflineAccountRegistry } from './OfflineAccountRegistry'
import { SyncLoop, type SyncAccountContext } from './SyncLoop'
import type { TokenBroker } from './TokenBroker'
import type {
  WorkspaceView,
  WorkspaceWorkerCalls,
} from './workspace-worker-protocol'
import {
  WorkspaceWorkerClient,
  WorkspaceWorkerError,
} from './WorkspaceWorkerClient'

type Actor = Pick<WorkspaceWorkerClient, 'call' | 'close'>
type AccountContext = Omit<SyncAccountContext, 'worker'> & { worker: Actor }
type LoopStatus = 'idle' | 'syncing' | 'offline' | 'sign-in-required'
type SessionEnd = Exclude<SignOutResult, { status: 'flush-failed' }>
type ControllerOptions = {
  directory: string
  workerScript: string | URL
  broker: Pick<TokenBroker, 'acquire' | 'reset' | 'revoke'>
  transport: (token: string) => CompletionSyncTransport
  mcpClient?: (token: string) => McpAccountClient
  /** Asks the server, without a sign-in, whether an account was deleted. */
  wasDeleted: (accountId: string) => Promise<boolean>
  /** Pre-offline plaintext notes, imported once by the v1 migration. */
  legacyNotes: () => Record<string, string>
  requestFlush: (generation: number) => Promise<boolean>
  /** Releases the editor's exit barrier after a flush that does not close the window (sign-out). */
  releaseEditorBarrier?: () => void
  onSnapshot: (snapshot: OfflineEditorSnapshot) => void
  /** Removes the sign-in from the default session of this Mac (wraps `endLocalSession`). */
  endLocalSession: () => Promise<SessionEnd>
  registry?: OfflineAccountRegistry
  actor?: () => Actor
  /** Redacted log sink: codes, ids, counts and file names, never writing, category names, emails or tokens. */
  log?: (line: string) => void
  /** How long sign-out waits for the server to end the session. It goes on without an answer. */
  revokeTimeoutMs?: number
  /** Bound on awaiting an in-flight sync request at sign-out. */
  settleTimeoutMs?: number
}

/** How long sign-out waits for the server to end the session. */
const REMOTE_REVOKE_TIMEOUT_MS = 5000

/** How long the server's "no" about a deleted account is believed while sync does not work. */
const NOT_DELETED_MS = 60 * 60 * 1000

/**
 * Owns the device workspace, the optional account attachment and background synchronization.
 *
 * Main creates one controller before opening the bundled panel. The editor is always
 * `ready` from local disk (or `recovery`); an account only adds sync (#216). UI IPC must
 * validate its window/frame before calling these generation-bound methods. A remembered or
 * payload-supplied account id never authenticates a request: `auth-set-user` is a trigger, and
 * the identity comes from an authenticated `account.whoami` call.
 * @example const controller = new OfflineEditorController(options); await controller.initialize()
 */
export class OfflineEditorController {
  private readonly registry: OfflineAccountRegistry
  private actorInstance: Actor | null = null
  /** What could not be saved last, by category, until that note is saved or the page lists all of it. */
  private readonly failedDrafts = new Map<string, UnsavedDraft>()
  /** What the page has listed as unsaved. Only the next list ends it, or an exit with everything saved. */
  private listedDrafts: UnsavedDraft[] = []
  private readonly loop: SyncLoop
  private registryState: DeviceRegistry | null = null
  private context: AccountContext | null = null
  private recovery: AccountContext | null = null
  private pendingCommands = 0
  private readonly snapshotWaiters = new Set<() => void>()
  private generation = 0
  private clearTimer: ReturnType<typeof setTimeout> | null = null
  private snapshotSequence = 0
  private loopStatus: LoopStatus = 'syncing'
  /** The verified identity of the session seen in this process run; it can be another account than the bound one. */
  private signedIn: { clerkId: string; email: string | null } | null = null
  /** One app-local identity per restored or newly offered connection prompt. */
  private connectPromptId = randomUUID()
  private firstUpload: AccountStatus['firstUpload'] = null
  private signOutRun: Promise<SignOutResult> | null = null
  /** The attempt of **Retry** on the recovery screen, while it runs. */
  private reopenRun: Promise<void> | null = null
  private clearRun: Promise<SignOutResult> | null = null
  /** Queued and verifying login notifications can temporarily block an older connection prompt. */
  private readonly pendingSignIns = new Set<{ clerkId: string }>()
  /** Set while a sign-out or Clear again runs; resolves to whether it actually ended the session. */
  private sessionEnding: Promise<boolean> | null = null
  /** Settles {@link sessionEnding} early, once the sweep is done; logins after it are new sessions. */
  private releaseSessionEnd: ((ended: boolean) => void) | null = null
  private sessionTail: Promise<void> = Promise.resolve()
  /** Serializes every registry write that attaches or ends the session, so they never interleave. */
  private sessionLock: Promise<unknown> = Promise.resolve()
  /** Bumped just before a session is ended; an attach decided earlier is dropped. */
  private signOutEpoch = 0
  private mcpEpoch = 0
  private mcpAbort = new AbortController()
  private snapshot: OfflineEditorSnapshot = {
    phase: 'opening',
    generation: 0,
    sequence: 0,
  }

  constructor(private readonly options: ControllerOptions) {
    this.registry =
      options.registry ?? new OfflineAccountRegistry(options.directory)
    this.loop = new SyncLoop({
      context: () => this.syncContext(),
      broker: options.broker,
      transport: options.transport,
      displayEmail: () => this.signedIn?.email ?? this.pendingEmail,
      settleTimeoutMs: options.settleTimeoutMs,
      log: options.log,
      onView: (view, generation) => this.publishView(view, generation),
      onStatus: (status, generation) => {
        if (generation !== this.generation) return
        if (status === 'sign-in-required' && this.loopStatus !== status)
          this.invalidateMcpAccount()
        this.loopStatus = status
        this.publishSync()
        // An account that is gone looks like a lost connection or like a sign-in that ran out.
        if (status === 'idle') this.nextDeletionCheck = 0
        if (status === 'offline' || status === 'sign-in-required')
          void this.checkDeletion()
      },
    })
  }

  /** When a sync that does not work may ask again whether the account was deleted. */
  private nextDeletionCheck = 0

  /**
   * Finds out why the connected account cannot sync. The sync loop reports each pass that failed, and
   * only the first one after a good one asks; a "no" then counts for {@link NOT_DELETED_MS}.
   * @example void this.checkDeletion()
   */
  private async checkDeletion(): Promise<void> {
    const accountId = this.registryState?.attachedAccountId
    const now = Date.now()
    if (!accountId || now < this.nextDeletionCheck) return
    this.nextDeletionCheck = now + NOT_DELETED_MS
    // Without an answer the next pass asks again.
    if ((await this.learnDeletion(accountId)) === null)
      this.nextDeletionCheck = 0
  }

  /**
   * Asks the server about an account and remembers a "yes": sync ends, and another account may connect.
   * The notes, the finished lines and the binding stay as they are until somebody presses Connect.
   * @param accountId - The account that this Mac belongs to.
   * @returns
   * - true when it was deleted, and that is on the disk
   * - false when it was not
   * - null when nobody knows: no answer, or the disk refused it
   * @example if (await this.learnDeletion('user_123')) await this.offerConnect(who)
   */
  private async learnDeletion(accountId: string): Promise<boolean | null> {
    if (this.isDeleted(accountId)) return true
    try {
      if (!(await this.options.wasDeleted(accountId))) return false
      await this.withSessionLock(async () => {
        const isAttached = this.registryState?.attachedAccountId === accountId
        this.registryState = await this.registry.update({
          deletedAccountId: accountId,
          ...(isAttached ? { attachedAccountId: null } : {}),
        })
        if (!isAttached) return
        this.invalidateMcpAccount()
        await this.loop.stop()
        this.signedIn = null
        this.firstUpload = null
        this.pendingEmail = null
        this.loopStatus = 'idle'
      })
      this.options.log?.('ACCOUNT_DELETED')
      this.publishSync()
      return true
    } catch {
      return null
    }
  }

  /** The email stored at Connect time, used until the binding carries it. */
  private pendingEmail: string | null = null

  /**
   * The context the sync loop may use: only an attached account, never a bare session.
   * @example const syncContext = this.syncContext()
   */
  private syncContext(): SyncAccountContext | null {
    const accountId = this.registryState?.attachedAccountId
    if (!accountId || !this.context || this.registryState?.signOutPending)
      return null
    return {
      ownerId: accountId,
      generation: this.context.generation,
      worker: this.context.worker,
    }
  }

  /** Identifies the current attachment and lets pending reads immediately drop revoked account data.
   * @example const binding = controller.mcpAccountBinding()
   */
  mcpAccountBinding(): McpAccountBinding | null {
    const context = this.syncContext()
    if (
      !context ||
      this.sessionEnding ||
      (this.signedIn && this.signedIn.clerkId !== context.ownerId)
    )
      return null
    return {
      accountId: context.ownerId,
      generation: context.generation,
      epoch: this.mcpEpoch,
      signal: this.mcpAbort.signal,
    }
  }

  /** Reads the device and archive for MCP through the single storage owner.
   * @example const history = await controller.mcpDeviceHistory({from, before})
   */
  async mcpDeviceHistory(range: CompletionRange) {
    const context = this.requireContext(this.generation)
    return context.worker.call('mcpCompletionHistory', range)
  }

  /** Invokes an account operation only with a broker credential verified against the attached identity.
   * The owner must check the resulting binding again before later file writes or page delivery.
   * @throws {@link McpAccountError} when attachment, authorization or delivery fails.
   * @example await controller.withMcpAccount((client, signal) => client.completed.heatmap({ days: 365, timezone: 'Asia/Tokyo' }, { signal }))
   */
  async withMcpAccount<T>(
    work: McpAccountWork<T>,
    cancellation?: AbortSignal,
  ): Promise<T> {
    const binding = this.mcpAccountBinding()
    if (!binding) throw new McpAccountError('account-required', false)
    const signal = cancellation
      ? AbortSignal.any([binding.signal, cancellation])
      : binding.signal
    let dispatched = false
    const assertCurrent = (): void => {
      signal.throwIfAborted()
      const current = this.mcpAccountBinding()
      if (
        current?.accountId !== binding.accountId ||
        current.generation !== binding.generation ||
        current.epoch !== binding.epoch
      )
        throw new McpAccountError('account-changed', dispatched)
    }
    try {
      signal.throwIfAborted()
      const token = await this.options.broker.acquire(
        binding.accountId,
        binding.generation,
      )
      signal.throwIfAborted()
      if (token.status === 'signed-out')
        throw new McpAccountError('account-required', false)
      if (token.status !== 'ready' || !this.options.mcpClient)
        throw new McpAccountError('account-unavailable', false)
      if (token.credential.accountId !== binding.accountId)
        throw new McpAccountError('account-changed', false)
      const identity = await this.options
        .transport(token.credential.token)
        .whoami(signal)
      // Sign-out hides the binding while the editor saves, before revoking its signal.
      assertCurrent()
      if (identity.clerkId !== binding.accountId)
        throw new McpAccountError('account-changed', false)
      // Only this callback can dispatch the user's operation. The preceding calls verified identity.
      const client = this.options.mcpClient(token.credential.token)
      dispatched = true
      const result = await work(client, signal)
      assertCurrent()
      return result
    } catch (error) {
      const failure = mcpAccountFailure(error, dispatched)
      if (binding.signal.aborted)
        throw new McpAccountError(
          'account-changed',
          dispatched,
          failure.definiteRefusal,
        )
      // A caller disconnecting cancels only its read. A revoked credential invalidates every stored account page.
      if (
        !cancellation?.aborted &&
        (failure.code === 'account-required' ||
          failure.code === 'account-changed')
      )
        this.invalidateMcpAccount()
      throw failure
    }
  }

  /** Revokes pending account calls and all cached pages before another attachment can serve them.
   * @example this.invalidateMcpAccount()
   */
  private invalidateMcpAccount(): void {
    this.mcpEpoch++
    this.mcpAbort.abort()
    this.mcpAbort = new AbortController()
  }

  /**
   * Runs the v1 migration once, opens the device workspace from disk and, if an account is
   * attached, starts optional sync. Never waits for the network.
   * @example await controller.initialize()
   */
  async initialize(): Promise<void> {
    try {
      const migrated = await migrateWorkspaceV1({
        directory: this.options.directory,
        legacyNotes: this.options.legacyNotes(),
        log: this.options.log,
      })
      this.registryState = await this.registry.read()
      const worker = this.actor()
      const context = {
        ownerId: DEVICE_OWNER_ID,
        generation: this.generation,
        worker,
      }
      this.recovery = context
      if (!migrated.ok && !migrated.fileName.startsWith('device')) {
        // The v1 source is unreadable: never a fresh workspace; the files stay as they are.
        await this.publishRecovery(migrated.code)
        return
      }
      // A sign-out that crashed between detach and the session clear finishes first.
      if (this.registryState.signOutPending) await this.finishPendingSignOut()
      const view = await worker.call('open', null)
      this.context = context
      this.recovery = null
      this.publishView(view, this.generation)
      if (this.syncContext()) this.loop.wake()
    } catch {
      await this.publishRecovery()
    }
  }

  /** Returns a stable cached projection without waiting for network or reading full history.
   * @example const snapshot = controller.getSnapshot()
   */
  getSnapshot(): OfflineEditorSnapshot {
    return this.snapshot
  }

  /** Pins a task receipt to the workspace generation and account that issued the request.
   * @example const scope = this.captureMcpTaskScope(generation)
   */
  private captureMcpTaskScope(generation: number) {
    const accountId = this.mcpAccountBinding()?.accountId ?? null
    const epoch = this.mcpEpoch
    return {
      accountId,
      isCurrent: () =>
        !this.sessionEnding &&
        this.generation === generation &&
        this.mcpEpoch === epoch &&
        (this.mcpAccountBinding()?.accountId ?? null) === accountId,
    }
  }

  /** Commits an agent's addition under the session lock, then publishes the new revision to LiveEditor.
   * @throws {@link WorkspaceWorkerError} with an unknown result if the account changes after the write.
   * @example await controller.appendMcpTask(generation, {operationId, title, categoryId})
   */
  async appendMcpTask(
    generation: number,
    input: Omit<WorkspaceWorkerCalls['appendTask']['input'], 'accountId'>,
  ) {
    const scope = this.captureMcpTaskScope(generation)
    return this.withSessionLock(async () => {
      const context = this.requireContext(generation)
      if (!scope.isCurrent()) throw new WorkspaceWorkerError('account-changed')
      this.pendingCommands++
      try {
        const { view, addition } = await context.worker.call('appendTask', {
          ...input,
          accountId: scope.accountId,
        })
        this.publishView(view, generation)
        // The local write already committed. A changed account can only make its reply uncertain.
        if (!scope.isCurrent()) throw new WorkspaceWorkerError('result-unknown')
        return addition
      } finally {
        this.finishCommand()
      }
    })
  }

  /** Reads the stored addition in the account that entered the queue. Automatic recovery also verifies the original request.
   * @param original - The title and the explicit or implicit category choice from the interrupted call.
   * @example await controller.findMcpTask(generation, operationId)
   */
  async findMcpTask(
    generation: number,
    operationId: string,
    original?: WorkspaceWorkerCalls['findTaskAddition']['input']['original'],
  ) {
    const scope = this.captureMcpTaskScope(generation)
    const assertCurrent = (): void => {
      if (!scope.isCurrent()) throw new WorkspaceWorkerError('account-changed')
    }
    return this.withSessionLock(async () => {
      const context = this.requireContext(generation)
      assertCurrent()
      try {
        return await context.worker.call('findTaskAddition', {
          operationId,
          accountId: scope.accountId,
          original,
        })
      } finally {
        // Revocation also invalidates the worker's outcome when it arrives during the read.
        assertCurrent()
      }
    })
  }

  /**
   * Hands a replacement renderer the outcome of every already accepted command.
   * {@link OfflineEditorIPC} holds its initial read and notifications while this
   * waits, so old disk text cannot become editable before a late save is rescued.
   * Existing connected renderers continue editing while their commands run.
   * @example const snapshot = await controller.readSnapshot()
   */
  async readSnapshot(): Promise<OfflineEditorSnapshot> {
    while (this.pendingCommands > 0) {
      await new Promise<void>((resolve) => this.snapshotWaiters.add(resolve))
    }
    return this.snapshot
  }

  /**
   * Handles a trusted `auth-set-user` notification. The payload is only a trigger. For the attached
   * account it wakes the sync. Otherwise main confirms the account through an authenticated call with
   * the TokenBroker token, then decides between the Connect prompt (unbound Mac), attach (the bound
   * account) and staying detached (a different account). Calls are serialized.
   * @param clerkId - The id the login window reported; it never attaches an account on its own.
   * @example await controller.authenticated('user_123')
   */
  async authenticated(clerkId: string): Promise<void> {
    const notification = { clerkId }
    this.pendingSignIns.add(notification)
    try {
      // One arriving while a sign-out or Clear again runs waits for its outcome outside the queue.
      const ending = this.sessionEnding
      if (ending && (await ending)) return
      // A notification queued before a session end belongs to the session that ended.
      const epoch = this.signOutEpoch
      this.sessionTail = this.sessionTail
        .then(async () => this.handleSession(clerkId, epoch))
        .catch(() => undefined)
      await this.sessionTail
    } finally {
      this.pendingSignIns.delete(notification)
    }
  }

  /** Verifies the identity and routes it; see {@link authenticated}. */
  private async handleSession(clerkId: string, epoch: number): Promise<void> {
    if (!this.context || epoch !== this.signOutEpoch) return
    // Already attached to this account: only a wake, no identity round trip. A journaled sign-out
    // is not attached, so it takes the full path below and is cleared by the verified sign-in.
    if (
      this.registryState?.attachedAccountId === clerkId &&
      !this.registryState.signOutPending
    ) {
      this.loop.wake()
      return
    }
    const who = await this.verifyIdentity(clerkId)
    // A session end during the identity round trip wins, even one that already finished.
    const context = this.context
    if (!context || epoch !== this.signOutEpoch) return
    const known = await context.worker.call('binding', null)
    const previous = known?.accountId ?? this.registryState?.attachedAccountId
    // A deleted account can still have its sign-in, when Clerk failed; then nobody confirms who it is.
    const isUnclear = who ? previous !== who.clerkId : previous === clerkId
    if (previous && isUnclear) await this.learnDeletion(previous)
    if (!who) return
    // The decision commits under the session lock, so it lands wholly before or is dropped by a
    // session end that began meanwhile; network waits never hold the lock.
    await this.withSessionLock(async () =>
      this.commitSession(who, context, epoch),
    )
    this.publishSync()
  }

  /**
   * Writes {@link handleSession}'s routing decision unless a session end began since it was queued.
   * @param who - The verified identity.
   * @param context - The workspace. Its binding is read here, because Connect may just have changed it.
   * @param epoch - {@link signOutEpoch} when the notification arrived.
   * @example await this.withSessionLock(async () => this.commitSession(who, context, epoch))
   */
  private async commitSession(
    who: { clerkId: string; email: string | null },
    context: AccountContext,
    epoch: number,
  ): Promise<void> {
    if (epoch !== this.signOutEpoch) return
    const bound = await context.worker.call('binding', null)
    const attached = this.registryState?.attachedAccountId
    if (attached !== who.clerkId) this.invalidateMcpAccount()
    this.signedIn = who
    // A Connect that attached before the first sync pass wrote its binding still counts as bound.
    const boundTo = bound?.accountId ?? attached ?? null
    if (!boundTo || this.isDeleted(boundTo)) {
      // An unbound Mac waits for Connect; nothing is sent to the sync endpoints.
      await this.offerConnect(who)
    } else if (boundTo === who.clerkId) {
      this.pendingEmail = who.email
      this.registryState = await this.registry.update({
        attachedAccountId: who.clerkId,
        pendingConnect: null,
        signOutPending: false,
      })
      this.loop.wake()
    } else if (attached) {
      // Another account signed in over the bound one; detach and stay detached.
      await this.loop.stop()
      this.registryState = await this.registry.update({
        attachedAccountId: null,
      })
      // With no binding written yet the Mac is still unbound, so the new account may Connect.
      if (!bound) await this.offerConnect(who)
    }
  }

  /** Whether the server has said that this account was deleted.
   * @example if (this.isDeleted(binding.accountId)) return 'account-deleted'
   */
  private isDeleted(accountId: string): boolean {
    return this.registryState?.deletedAccountId === accountId
  }

  /**
   * Shows the Connect prompt for a verified account on an unbound Mac; clears the journal.
   * @param who - The verified identity from {@link handleSession}.
   * @example await this.offerConnect(who)
   */
  private async offerConnect(who: {
    clerkId: string
    email: string | null
  }): Promise<void> {
    this.registryState = await this.registry.update({
      pendingConnect: { accountId: who.clerkId, displayEmail: who.email ?? '' },
      signOutPending: false,
    })
    this.connectPromptId = randomUUID()
  }

  /** Projects the prompt that account status, Connect and Not now all address.
   * @example const pending = this.connectPrompt()
   */
  private connectPrompt() {
    const pending = this.registryState?.pendingConnect
    if (
      !pending ||
      (this.signedIn && this.signedIn.clerkId !== pending.accountId)
    )
      return null
    return { ...pending, promptId: this.connectPromptId }
  }

  /** Checks the displayed prompt immediately before Connect or Not now may change the session.
   * @example const pending = this.matchingConnectPrompt(promptId)
   */
  private matchingConnectPrompt(promptId: string) {
    const pending = this.connectPrompt()
    if (!pending || pending.promptId !== promptId) return null
    // A different login may already hold the browser session while its identity is being verified.
    for (const { clerkId } of this.pendingSignIns)
      if (clerkId !== pending.accountId) return null
    return pending
  }

  /**
   * Runs `task` after every earlier attach or session end finished ({@link sessionLock}).
   * Tasks never take the lock again, so it cannot deadlock.
   * @param task - Registry writes that must not interleave with another session change.
   * @returns The task's result.
   * @example await this.withSessionLock(async () => this.clearPendingSession())
   */
  private async withSessionLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.sessionLock.then(task)
    this.sessionLock = run.catch(() => undefined)
    return run
  }

  /**
   * Publishes `work` as the session end in flight, so {@link authenticated} can wait for its outcome.
   * The marker clears before the run resolves, so a login after it is never mistaken for one during it.
   * @param work - The sign-out or Clear again; `ended` says whether it actually ended the session.
   * @returns The run's result.
   * @example this.signOutRun = this.beginSessionEnd(async () => ({ result, ended: true }))
   */
  private async beginSessionEnd(
    work: () => Promise<{ result: SignOutResult; ended: boolean }>,
  ): Promise<SignOutResult> {
    let settle: (ended: boolean) => void = () => undefined
    const ending = new Promise<boolean>((resolve) => {
      settle = resolve
    })
    const release = (ended: boolean): void => {
      if (this.sessionEnding === ending) this.sessionEnding = null
      if (this.releaseSessionEnd === release) this.releaseSessionEnd = null
      settle(ended)
    }
    this.sessionEnding = ending
    this.releaseSessionEnd = release
    let ended = false
    try {
      const outcome = await work()
      ended = outcome.ended
      return outcome.result
    } finally {
      // A run released at its sweep already settled; settling again changes nothing.
      release(ended)
    }
  }

  /**
   * Confirms the signed-in account with an authenticated server call.
   * @returns The server's `{ clerkId, email }`, or null when unverifiable or mismatched
   * (`AUTH_IDENTITY_MISMATCH` is logged without any identity).
   * @example const who = await this.verifyIdentity(payload.clerkId)
   */
  private async verifyIdentity(
    claimedClerkId: string,
  ): Promise<{ clerkId: string; email: string | null } | null> {
    const token = await this.options.broker.acquire(null, this.generation)
    if (token.status !== 'ready') return null
    let who: Awaited<ReturnType<CompletionSyncTransport['whoami']>>
    try {
      who = await this.options.transport(token.credential.token).whoami()
    } catch {
      return null
    }
    if (
      who.clerkId !== claimedClerkId ||
      who.clerkId !== token.credential.accountId
    ) {
      this.options.log?.('AUTH_IDENTITY_MISMATCH')
      return null
    }
    return who
  }

  /**
   * Attaches the pending account after the user pressed Connect this Mac. The binding
   * is written by the first sync pass; nothing was sent before this. A Mac that belonged to a deleted
   * account forgets that one first, so all of its finished lines count as never sent.
   * @param promptId - The prompt shown by {@link accountStatus}.
   * @returns Whether that prompt was accepted.
   * @example if (await controller.connect(promptId)) showUploading()
   */
  async connect(promptId: string): Promise<boolean> {
    const pending = this.matchingConnectPrompt(promptId)
    const context = this.context
    if (!pending || !context || this.sessionEnding) return false
    const epoch = this.signOutEpoch
    const bound = await context.worker.call('binding', null)
    const deletedId =
      bound && this.isDeleted(bound.accountId) ? bound.accountId : null
    if (bound && !deletedId && bound.accountId !== pending.accountId)
      return false
    // The progress count is every unsent keep, archived history included.
    let total = await context.worker.call('pendingTotal', null)
    // Commits under the session lock: a session end that began meanwhile wins, and a newer sign-in
    // that replaced the prompt is never attached under the old account.
    const accepted = await this.withSessionLock(async () => {
      if (
        epoch !== this.signOutEpoch ||
        this.context !== context ||
        this.sessionEnding ||
        !this.matchingConnectPrompt(promptId)
      )
        return false
      if (deletedId) {
        const view = await context.worker.call('forgetAccount', {
          accountId: deletedId,
        })
        this.publishView(view, context.generation)
        // The lines that the deleted account had count as never sent now.
        total = await context.worker.call('pendingTotal', null)
      }
      this.firstUpload = total > 0 ? { state: 'uploading', count: total } : null
      this.pendingEmail = pending.displayEmail || null
      this.registryState = await this.registry.update({
        attachedAccountId: pending.accountId,
        deletedAccountId: null,
        pendingConnect: null,
        signOutPending: false,
      })
      return true
    })
    if (!accepted) return false
    // Nothing is there before the first pass is through, and an answer about another account says nothing here.
    this.loopStatus = 'syncing'
    this.nextDeletionCheck = 0
    this.loop.wake()
    this.publishSync()
    return true
  }

  /**
   * Declines the pending Connect: the prompt is dropped and the session ends locally.
   * @param promptId - The prompt shown by {@link accountStatus}.
   * @returns The sign-out result; offline, the remote revoke is simply skipped.
   * @throws {@link WorkspaceWorkerError} if the prompt has been replaced or answered.
   * @example await controller.notNow(promptId)
   */
  async notNow(promptId: string): Promise<SignOutResult> {
    // Connect and sign-in commit under the same lock. A stale prompt must never end a new session.
    return this.withSessionLock(async () => {
      if (this.sessionEnding || !this.matchingConnectPrompt(promptId))
        throw new WorkspaceWorkerError('connection-not-pending')
      return this.startSignOut(async (generation) => {
        // A sign-in notification can arrive while the editor confirms its flush.
        if (!this.matchingConnectPrompt(promptId))
          throw new WorkspaceWorkerError('connection-not-pending')
        return this.endSession(generation)
      })
    })
  }

  /**
   * Whether this Mac is attached to its account; used by {@link accountState} and {@link signOut}.
   * A journaled sign-out is never attached, even if its detach write was deferred.
   * @returns True when an account is attached and no sign-out is journaled.
   * @example if (!this.isAttached()) return shared
   */
  private isAttached(): boolean {
    return Boolean(
      this.registryState?.attachedAccountId &&
      !this.registryState.signOutPending,
    )
  }

  /**
   * Classifies the account relationship: attached, signed out with a binding, another account, or an
   * account that was deleted.
   * @param binding - The workspace binding, or null before the first attach.
   * @returns The {@link AccountState} shown by Settings ▸ Account.
   * @example const state = this.accountState(view?.binding ?? null)
   */
  private accountState(binding: { accountId: string } | null): AccountState {
    if (this.isAttached()) return 'attached'
    if (!binding) return 'never-attached'
    if (this.isDeleted(binding.accountId)) return 'account-deleted'
    const isOtherAccount =
      this.signedIn !== null && this.signedIn.clerkId !== binding.accountId
    return isOtherAccount ? 'other-account' : 'signed-out'
  }

  /**
   * What Settings ▸ Account renders: derived from the registry, the binding and the
   * session verified in this run.
   * @example const status = controller.accountStatus()
   */
  accountStatus(): Omit<AccountStatus, 'signIn'> {
    const view =
      this.snapshot.phase === 'ready' ? this.snapshot.workspace : null
    const binding = view?.binding ?? null
    const pending = this.connectPrompt()
    const state = this.accountState(binding)
    return {
      state,
      boundEmail: binding?.displayEmail ?? null,
      signedInEmail:
        state === 'other-account' ? (this.signedIn?.email ?? null) : null,
      waitingCount: view?.pendingCount ?? 0,
      // Nobody can compare a change with an account that is gone.
      needsALookCount:
        state === 'account-deleted' ? 0 : (view?.needsALookCount ?? 0),
      lastSyncedAt: binding?.lastSyncedAt ?? null,
      pendingConnect: pending
        ? { displayEmail: pending.displayEmail, promptId: pending.promptId }
        : null,
      firstUpload: this.firstUpload,
    }
  }

  /**
   * One implementation behind `account.signOut`, `auth-logout` and the tool `sign_out`. It runs these steps:
   * 1. flush the editor to disk (a failure cancels with no side effect, SIGNOUT_FLUSH_FAILED);
   * 2. journal `signOutPending`, so the next start finishes what a crash cut off, stop the loop (<= 5 s) and persist the detach;
   * 3. best-effort remote revoke (<= 5 s; skipped offline, SIGNOUT_REMOTE_REVOKE_SKIPPED);
   * 4. end the local session (origin-scoped storage + cookie sweep + read-back).
   * The editor stays `ready` with identical content. The binding, the outbox and `lastSyncedAt` stay
   * for the next sign-in, also when a different account was signed in.
   * @returns `signed-out`, `signed-out-residual` (names/domains only) or `flush-failed`.
   * @example const result = await controller.signOut()
   */
  async signOut(): Promise<SignOutResult> {
    // A Clear again in flight answers a different request (it may find nothing to clear); let it
    // finish, then sign out. Concurrent sign-outs share one run.
    const clearing = this.clearRun
    if (clearing) await clearing.catch(() => undefined)
    while (this.signOutRun) {
      try {
        return await this.signOutRun
      } catch (error) {
        // A stale Not now prompt can refuse its own request before clearing any session.
        if (
          !(error instanceof WorkspaceWorkerError) ||
          error.reason !== 'connection-not-pending'
        )
          throw error
      }
    }
    return this.startSignOut(async (generation) =>
      this.withSessionLock(async () => this.endSession(generation)),
    )
  }

  /** Shares one flush and session end between callers. A pending prompt already holds the session lock.
   * @example return this.startSignOut(async (generation) => this.endSession(generation))
   */
  private async startSignOut(
    end: (generation: number) => Promise<SignOutResult>,
  ): Promise<SignOutResult> {
    this.signOutRun ??= this.beginSessionEnd(async () => {
      try {
        const result = await this.runSignOut(end)
        return { result, ended: result.status !== 'flush-failed' }
      } finally {
        this.signOutRun = null
      }
    })
    return this.signOutRun
  }

  private async runSignOut(
    end: (generation: number) => Promise<SignOutResult>,
  ): Promise<SignOutResult> {
    const generation = this.generation
    const flushed = await this.options
      .requestFlush(generation)
      .catch(() => false)
    if (!flushed || generation !== this.generation) return this.flushFailed()
    // Sign-out keeps the editor open, so its flush must not leave editing blocked.
    this.options.releaseEditorBarrier?.()
    return end(generation)
  }

  /**
   * Steps 2-4 of {@link signOut}, under the session lock so no attach lands in between.
   * @param generation - The controller generation the flush succeeded for.
   * @returns The session-end result, or `flush-failed` when the journal could not be written.
   * @example return this.withSessionLock(async () => this.endSession(generation))
   */
  private async endSession(generation: number): Promise<SignOutResult> {
    try {
      this.registryState = await this.registry.update({
        signOutPending: true,
        pendingConnect: null,
      })
    } catch {
      return this.flushFailed()
    }
    // Only a sign-out that goes ahead (its journal is on disk) invalidates logins decided before it;
    // under the lock, an attach that committed first is then ended by the steps below.
    this.signOutEpoch += 1
    this.invalidateMcpAccount()
    await this.loop.stop()
    try {
      this.registryState = await this.registry.update({
        attachedAccountId: null,
      })
    } catch {
      // The journaled `signOutPending` still forces the detach in finishPendingSignOut (or on restart).
      this.options.log?.('SIGNOUT_DETACH_DEFERRED')
    }
    this.signedIn = null
    this.firstUpload = null
    this.pendingEmail = null
    this.loopStatus = 'idle'
    this.publishSync()
    const revoked = await this.options.broker
      .revoke(
        generation,
        this.options.revokeTimeoutMs ?? REMOTE_REVOKE_TIMEOUT_MS,
      )
      .catch(() => 'skipped' as const)
    if (revoked === 'skipped')
      this.options.log?.('SIGNOUT_REMOTE_REVOKE_SKIPPED')
    // Destroy the hidden document first so it cannot refresh the session during the sweep.
    this.options.broker.reset()
    return this.finishPendingSignOut()
  }

  /** Logs that a sign-out was cancelled, and gives the answer for it. */
  private flushFailed(): SignOutResult {
    this.options.log?.('SIGNOUT_FLUSH_FAILED')
    return { status: 'flush-failed', code: 'SIGNOUT_FLUSH_FAILED' }
  }

  /**
   * Runs step 4 of {@link signOut} and clears the journal only when no sign-in cookie was left. Called by
   * {@link signOut}, by {@link initialize} for a marker left by a crash, and by
   * {@link clearAgain}.
   * @returns The session-end result.
   * @example await this.finishPendingSignOut()
   */
  private async finishPendingSignOut(): Promise<SessionEnd> {
    this.options.broker.reset()
    // A sweep that throws may have left sign-in data; keep the journal and offer Clear again.
    const result: SessionEnd = await this.options
      .endLocalSession()
      .catch((): SessionEnd => {
        this.options.log?.('SIGNOUT_SWEEP_FAILED')
        return {
          status: 'signed-out-residual',
          code: 'SIGNOUT_RESIDUAL_COOKIE',
          cookieNames: [],
          domains: [],
        }
      })
    // The sweep is done: a login reported from here on created a new session, so it is not dropped
    // (it queues behind the lock and commits after the detach below).
    this.releaseSessionEnd?.(true)
    // A journaled sign-out always ends detached, even when the earlier detach write failed.
    if (result.status === 'signed-out') {
      try {
        this.registryState = await this.registry.update({
          signOutPending: false,
          attachedAccountId: null,
        })
      } catch {
        // The journal stays set, so the next launch (or Clear again) finishes the detach.
        this.options.log?.('SIGNOUT_DETACH_DEFERRED')
      }
    }
    this.publishSync()
    return result
  }

  /**
   * The "Clear again" action after a residual result: reruns only step 4 of {@link signOut}.
   * Called by the Settings IPC; serialized with sign-ins and sign-outs by the session lock.
   * @returns
   * - The sweep's result while a sign-out is journaled
   * - The running sign-out's result when one is already in flight
   * - `signed-out` without sweeping when a later sign-in already cleared the journal
   * @example await controller.clearAgain() // => { status: 'signed-out' }
   */
  async clearAgain(): Promise<SignOutResult> {
    // A sign-out in flight ends the session anyway, unless it is cancelled (then clear as asked);
    // a Clear again in flight is this same request.
    const signingOut = this.signOutRun
    if (signingOut) {
      const shared = await signingOut
      if (shared.status !== 'flush-failed') return shared
    }
    if (this.clearRun) return this.clearRun
    // A sign-in that completed since the residual result already cleared the journal; leave it alone.
    if (!this.registryState?.signOutPending) return { status: 'signed-out' }
    this.clearRun = this.beginSessionEnd(async () => {
      try {
        return await this.withSessionLock(async () =>
          this.clearPendingSession(),
        )
      } finally {
        this.clearRun = null
      }
    })
    return this.clearRun
  }

  /**
   * The body of {@link clearAgain}, run under the session lock: an attach already committing lands
   * first, and when it cleared the journal nothing is swept and no login is invalidated.
   * @returns The sweep's result and `ended: true`, or `signed-out` with `ended: false`.
   * @example await this.withSessionLock(async () => this.clearPendingSession())
   */
  private async clearPendingSession(): Promise<{
    result: SignOutResult
    ended: boolean
  }> {
    if (!this.registryState?.signOutPending)
      return { result: { status: 'signed-out' }, ended: false }
    // Only a sweep that goes ahead invalidates logins decided before it.
    this.signOutEpoch += 1
    return { result: await this.finishPendingSignOut(), ended: true }
  }

  /**
   * Drops the finished first-upload progress once Settings has shown it, so the line
   * that says what is on CoreLive Dashboard appears once.
   * @example controller.acknowledgeFirstUpload()
   */
  acknowledgeFirstUpload(): void {
    if (this.firstUpload?.state !== 'done') return
    this.firstUpload = null
    this.publishSync()
  }

  /** Session expiry pauses synchronization while preserving the local workspace.
   * @example controller.sessionUnavailable()
   */
  sessionUnavailable(): void {
    this.invalidateMcpAccount()
    this.options.broker.reset()
    if (this.isAttached()) {
      this.loopStatus = 'sign-in-required'
      this.publishSync()
    }
  }

  /**
   * Retries synchronization and due clearing; editing is never affected. On the recovery
   * screen, **Retry** opens the files on disk again instead, which replaces none of them.
   * @example controller.retrySync()
   */
  retrySync(): void {
    if (!this.context) {
      // A second press waits for the first, so the files are never opened twice at once.
      if (this.snapshot.phase === 'recovery' && !this.isShuttingDown)
        this.reopenRun ??= this.initialize().finally(() => {
          this.reopenRun = null
        })
      return
    }
    void this.clearDue(this.context)
    if (this.syncContext()) this.loop.wake()
  }

  /**
   * Commits a generation-bound editor command. The departing account remains
   * active until its challenged final save finishes, then old commands are rejected.
   * @example await controller.command(generation, command)
   */
  async command(
    generation: number,
    input: unknown,
  ): Promise<OfflineCommandResult> {
    const parsed = WorkspaceCommandSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: 'invalid-command' }
    const command = parsed.data
    const context =
      this.context?.generation === generation ? this.context : null
    if (!context) return { ok: false, reason: 'account-changed' }
    this.pendingCommands++
    try {
      const { writtenDraft, ...view } = await context.worker.call(
        'command',
        command,
      )
      if (command.type === 'save') this.failedDrafts.delete(command.categoryId)
      const current = this.context === context && generation === this.generation
      if (current) {
        this.publishView(view, generation)
        if (!['save', 'select', 'clear', 'preferences'].includes(command.type))
          this.loop.wake()
      }
      return {
        ok: true,
        generation,
        revision: view.revision,
        workspace: current ? view : null,
        ...(current ? { writtenDraft } : {}),
      }
    } catch (error) {
      const reason =
        error instanceof WorkspaceWorkerError ? error.reason : 'storage-failed'
      const detail =
        error instanceof WorkspaceWorkerError ? error.detail : undefined
      if (
        command.type === 'save' &&
        !command.requireActiveCategory &&
        reason !== 'revision-conflict'
      ) {
        this.failedDrafts.set(command.categoryId, command)
        // A replacement renderer must receive rescued writing before any later refresh.
        if (this.snapshot.phase === 'ready')
          this.publishView(this.snapshot.workspace, generation)
      }
      return { ok: false, reason, ...(detail ? { detail } : {}) }
    } finally {
      this.finishCommand()
    }
  }

  /** All writing that only main has, for a page that starts anew.
   * @example const unsavedDrafts = this.unsavedDrafts()
   */
  private unsavedDrafts(): UnsavedDraft[] {
    return [...this.listedDrafts, ...this.failedDrafts.values()]
  }

  /** Keeps what the disk has not taken, as the page lists it, for a page that starts anew. An empty list ends it.
   * @example controller.keepUnsaved(generation, drafts)
   */
  keepUnsaved(generation: number, drafts: UnsavedDraft[]): void {
    if (this.context?.generation !== generation) return
    this.failedDrafts.clear()
    this.listedDrafts = drafts
    if (this.snapshot.phase === 'ready')
      this.publishView(this.snapshot.workspace, generation)
  }

  /**
   * Releases initial snapshot readers only after the last accepted command settles.
   * {@link OfflineEditorController.command} calls this for success and failure.
   * @example this.finishCommand()
   */
  private finishCommand(): void {
    this.pendingCommands--
    if (this.pendingCommands !== 0) return
    for (const resolve of this.snapshotWaiters) resolve()
    this.snapshotWaiters.clear()
  }

  /**
   * Protects main-retained writing when no renderer can answer a flush challenge.
   * {@link OfflineEditorIPC.flush} checks this for an unavailable renderer, and
   * {@link OfflineEditorController.shutdown} rechecks after awaiting any flush.
   * @param generation - The account generation challenged before the asynchronous exit.
   * @returns Whether no command or failed-save rescue can be discarded by that exit.
   * @example if (!controller.canLeaveWithoutRenderer(generation)) return false
   */
  canLeaveWithoutRenderer(generation: number): boolean {
    return (
      generation === this.generation &&
      this.pendingCommands === 0 &&
      this.unsavedDrafts().length === 0
    )
  }

  /** Provides bounded recovery/sync inspection only to the currently selected account generation.
   * @example await controller.details(generation, 0, 50)
   */
  async details(generation: number, offset: number, limit: number) {
    return this.requireContext(generation).worker.call('details', {
      offset,
      limit,
    })
  }

  /**
   * Conflicts, refusals and history of the category sync, for the page reached from Settings ▸ Account
   * and for AI agents. Actions run as `syncDetailAction` commands.
   * @example const details = await controller.syncDetails(generation)
   */
  async syncDetails(generation: number) {
    return this.requireContext(generation).worker.call('syncDetails', null)
  }

  /** Reads a specific owned draft for revision-conflict repair without changing the visible category.
   * @example await controller.draft(generation, categoryId)
   */
  async draft(generation: number, categoryId: string) {
    return this.requireContext(generation).worker.call('draft', { categoryId })
  }

  /** Reads a note for LiveEditor, which stands still until it has the answer and then opens the note.
   * @example await controller.draftNow(generation, categoryId)
   */
  async draftNow(generation: number, categoryId: string) {
    return this.requireContext(generation).worker.call('draftNow', {
      categoryId,
    })
  }

  /** Reads one revision-bound draft page without transferring the rest of its writing to main.
   * @example await controller.draftPage(generation, { categoryId, page: { offset: 0, limit: 32768 } })
   */
  async draftPage(
    generation: number,
    input: WorkspaceWorkerCalls['draftPage']['input'],
  ) {
    return this.requireContext(generation).worker.call('draftPage', input)
  }

  /** The folder that holds the notes, their recovery copy and their archive. */
  get filesFolder(): string {
    return this.options.directory
  }

  /** Keeps every eligible restart Undo available beyond the small initial toast projection.
   * @param search - Leaves only the lines that contain this text.
   * @example await controller.undoHistory(generation, 20, 50, 'invoice')
   */
  async undoHistory(
    generation: number,
    offset: number,
    limit: number,
    search = '',
  ) {
    return this.requireContext(generation).worker.call('undoHistory', {
      offset,
      limit,
      search,
    })
  }

  /** Tells when the finished line with the caret was finished.
   * @example await controller.finishedLine(generation, completionId) // => { completedAt: 1798726800000 }
   */
  async finishedLine(generation: number, completionId: string) {
    return this.requireContext(generation).worker.call('finishedLine', {
      completionId,
    })
  }

  /** Counts the finished lines of this Mac for each day of a year.
   * @example await controller.year(generation, { lastDay: '2026-12-31', timezone: 'Asia/Tokyo' })
   */
  async year(generation: number, query: FinishedYearQuery) {
    return this.requireContext(generation).worker.call('finishedYear', query)
  }

  /** Reads one page of the lines that were finished on a day.
   * @example await controller.yearDay(generation, { day: '2026-12-31', timezone: 'Asia/Tokyo', offset: 0, limit: 100 })
   */
  async yearDay(generation: number, query: FinishedDayQuery) {
    return this.requireContext(generation).worker.call('finishedDay', query)
  }

  /** Lists preserved older-binary changes only inside the selected account's recovery panel.
   * @example await controller.recoveryCopies(generation, 0, 50)
   */
  async recoveryCopies(generation: number, offset: number, limit: number) {
    return this.requireContext(generation).worker.call('recoveryCopies', {
      offset,
      limit,
    })
  }

  /** Returns only the current account's export; main owns any save-dialog destination.
   * @example const data = await controller.export(generation)
   */
  async export(generation: number): Promise<string> {
    const context = this.context ?? this.recovery
    if (
      !context ||
      context.generation !== generation ||
      generation !== this.generation
    )
      throw new WorkspaceWorkerError('account-changed')
    return context.worker.call('export', null)
  }

  /** Previews a validated recovery generation without writing or resetting the workspace.
   * @example await controller.previewRecovery(generation)
   */
  async previewRecovery(generation: number): Promise<OfflineRecoveryPreview> {
    if (
      !this.recovery ||
      this.recovery.generation !== generation ||
      generation !== this.generation
    )
      throw new WorkspaceWorkerError('account-changed')
    return this.recovery.worker.call('previewRecovery', null)
  }

  /** Restores only after the renderer's explicit confirmation; preserves the invalid primary file.
   * @example await controller.recover(generation)
   */
  async recover(generation: number): Promise<boolean> {
    // The files may have opened after all; then there is nothing to restore over them.
    await this.reopenRun
    const context = this.recovery
    if (
      !context ||
      context.generation !== generation ||
      generation !== this.generation
    )
      return false
    try {
      const view = await context.worker.call('recover', null)
      if (generation !== this.generation) return false
      this.context = context
      this.recovery = null
      this.publishView(view, generation)
      if (this.syncContext()) this.loop.wake()
      return true
    } catch {
      return false
    }
  }

  /** True from the start of a quit until it is done or refused; {@link OfflineEditorIPC.shown} and {@link retrySync} read it. */
  isShuttingDown = false

  /** Flushes before ordinary quit; a storage error keeps the editor open for Retry/Copy writing.
   * @example if (await controller.shutdown()) app.quit()
   */
  async shutdown(): Promise<boolean> {
    let isClosed = false
    this.isShuttingDown = true
    try {
      isClosed = await this.closeForQuit()
      return isClosed
    } finally {
      this.isShuttingDown = isClosed
    }
  }

  /** Does the work of {@link shutdown}.
   * @returns False when the writing could not be saved, so everything stays open.
   * @example const isClosed = await this.closeForQuit()
   */
  private async closeForQuit(): Promise<boolean> {
    // A sign-out or Clear again in flight finishes first, so quitting never strands it before its
    // journal (or detach) reaches disk.
    await this.signOutRun?.catch(() => undefined)
    await this.clearRun?.catch(() => undefined)
    await this.reopenRun
    const generation = this.generation
    if (!(await this.options.requestFlush(generation))) return false
    // The page has saved everything, also under another category when somebody merged the one of a refused save.
    this.failedDrafts.clear()
    this.listedDrafts = []
    if (!this.canLeaveWithoutRenderer(generation)) return false
    this.invalidateMcpAccount()
    this.generation++
    this.context = null
    if (this.clearTimer) clearTimeout(this.clearTimer)
    this.clearTimer = null
    await this.loop.stop()
    this.options.broker.reset()
    const actor = this.actorInstance
    this.actorInstance = null
    if (actor) {
      await actor.call('open', null).catch(() => undefined)
      await actor.close()
    }
    return true
  }

  /** Creates exactly one storage writer for the device workspace in this process.
   * @example const actor = this.actor()
   */
  private actor(): Actor {
    this.actorInstance ??=
      this.options.actor?.() ??
      new WorkspaceWorkerClient({
        directory: join(this.options.directory, 'workspaces'),
        ownerId: DEVICE_OWNER_ID,
        script: this.options.workerScript,
      })
    return this.actorInstance
  }

  /** Rejects stale UI requests before any account-specific information is read.
   * @example const context = this.requireContext(generation)
   */
  private requireContext(generation: number): AccountContext {
    if (!this.context || generation !== this.generation)
      throw new WorkspaceWorkerError('account-changed')
    return this.context
  }

  /** Publishes only monotonically newer views for the active account generation.
   * @example this.publishView(view, generation)
   */
  private publishView(view: WorkspaceView, generation: number): void {
    if (
      !this.context ||
      this.context.ownerId !== view.ownerId ||
      generation !== this.generation
    )
      return
    if (
      this.snapshot.phase === 'ready' &&
      this.snapshot.workspace.revision > view.revision
    )
      return
    const unsavedDrafts = this.unsavedDrafts()
    this.publish({
      phase: 'ready',
      generation,
      workspace: view,
      sync: this.syncStatus(view),
      ...(unsavedDrafts.length > 0 ? { unsavedDrafts } : {}),
    })
    if (this.clearTimer) clearTimeout(this.clearTimer)
    this.clearTimer = null
    const now = Date.now()
    const midnight = new Date(now)
    midnight.setHours(24, 0, 0, 0)
    // Expiry and day changes are local clock events, even without another edit or network response.
    const next = Math.min(
      now + 60000,
      midnight.getTime(),
      view.nextClearAt ?? Infinity,
      view.nextUndoAt === null ? Infinity : view.nextUndoAt + 1,
    )
    this.scheduleClear(this.context, Math.max(0, next - now))
  }

  /**
   * Derives the sync status. Detached (never attached, signed out, another account) is
   * always `local-only`, so the editor shows only its save line; "sign in to sync" is
   * reserved for an attached account whose session expired.
   * @example const sync = this.syncStatus(view)
   */
  private syncStatus(view: WorkspaceView): OfflineSyncStatus {
    const base = {
      waitingCount: view.pendingCount,
      lastSyncedAt: view.binding?.lastSyncedAt ?? null,
      // For LiveEditor, a Mac whose account is gone is a Mac without an account.
      boundEmail:
        view.binding && !this.isDeleted(view.binding.accountId)
          ? view.binding.displayEmail
          : null,
    }
    if (!this.isAttached()) return { state: 'local-only', ...base }
    switch (this.loopStatus) {
      case 'syncing':
        return { state: 'syncing', ...base }
      case 'offline':
        return { state: 'waiting', ...base }
      case 'sign-in-required':
        return { state: 'sign-in-to-sync', ...base }
      case 'idle':
        // A line that waits for a decision stays in the count, and the Mac is still connected.
        return { state: 'synced', ...base }
    }
  }

  /** Re-publishes the current ready snapshot with a recomputed sync status and first-upload progress.
   * @example this.publishSync()
   */
  private publishSync(): void {
    if (this.snapshot.phase !== 'ready') return
    const { workspace } = this.snapshot
    const sync = this.syncStatus(workspace)
    if (
      this.firstUpload?.state === 'uploading' &&
      this.loopStatus === 'idle' &&
      workspace.pendingCount === 0
    )
      this.firstUpload = { state: 'done', count: this.firstUpload.count }
    this.publish({ ...this.snapshot, sync })
  }

  /** Clears acknowledged completed lines on schedule even if the renderer is hidden or restarted.
   * A later edit has a different stored occurrence/text and survives the service's clear guard.
   * @example await this.clearDue(context)
   */
  private async clearDue(context: AccountContext): Promise<void> {
    try {
      const view = await context.worker.call('clearDue', null)
      if (this.context === context) this.publishView(view, context.generation)
    } catch {
      if (this.context === context && this.snapshot.phase === 'ready') {
        this.publish({ ...this.snapshot, storageError: true })
        this.scheduleClear(context, 3000)
      }
    }
  }

  /** Binds delayed-clear retries to the current account, never a departing account's renderer.
   * @example this.scheduleClear(context, 500)
   */
  private scheduleClear(context: AccountContext, delay: number): void {
    if (this.clearTimer) clearTimeout(this.clearTimer)
    this.clearTimer = setTimeout(
      () => {
        this.clearTimer = null
        if (this.context === context) void this.clearDue(context)
      },
      Math.min(delay, 2147483647),
    )
    this.clearTimer.unref?.()
  }

  /** Offers validated recovery without silently resetting data or disclosing another account.
   * @example await this.publishRecovery('invalid')
   */
  private async publishRecovery(reason = 'storage-failed'): Promise<void> {
    const generation = this.generation
    let canRecover = false
    if (this.recovery)
      canRecover = await this.recovery.worker
        .call('previewRecovery', null)
        .then(
          () => true,
          () => false,
        )
    if (generation === this.generation)
      this.publish({ phase: 'recovery', generation, reason, canRecover })
  }

  /** Updates the cached UI projection; the main IPC adapter owns exact recipient validation.
   * @example this.publish(snapshot)
   */
  private publish(snapshot: OfflineEditorSnapshot): void {
    this.snapshot = { ...snapshot, sequence: ++this.snapshotSequence }
    this.options.onSnapshot(this.snapshot)
  }
}
