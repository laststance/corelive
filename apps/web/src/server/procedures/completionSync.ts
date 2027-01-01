import { SyncOutcomeSchema } from '@corelive/desktop-contract/category-sync'
import {
  SyncApplyInputSchema,
  SyncBootstrapOutputSchema,
  SyncCheckpointInputSchema,
  SyncReceiptsInputSchema,
  SyncReceiptsOutputSchema,
} from '@corelive/desktop-contract/offline-sync'
import {
  CompletionSyncReceiptSchema,
  CountCheckpointSchema,
  EditorCategorySchema,
  type CompletionProjection,
  type CompletionSyncOperation,
  type CompletionSyncReceipt,
} from '@corelive/desktop-contract/offline-workspace'
import { call, ORPCError } from '@orpc/server'
import { and, desc, eq, sql } from 'drizzle-orm'

import { db } from '@/db'
import { requireRow } from '@/db/requireRow'
import {
  categoryDeletionTable,
  completedTable,
  syncReceiptTable,
  completionSyncStateTable,
} from '@/db/schema'
import { runTransaction } from '@/db/transaction'
import { authMiddleware } from '@/server/middleware/auth'

import {
  findOwnedCategory,
  listCategories,
  lockCategoryOwner,
} from './category'
import {
  digestOperation,
  findStoredReceipt,
  readStoredReceipts,
} from './syncReceiptStore'

type Transaction = Parameters<Parameters<typeof runTransaction>[0]>[0]
type SyncState = typeof completionSyncStateTable.$inferSelect
const FUTURE_TOLERANCE_MS = 300_000

/** Converts persisted UTC instants into the serializable projection used by all hosts.
 * @example projection(state)
 */
function projection(state: SyncState): CompletionProjection {
  return {
    completionId: state.completionId,
    revision: state.revision,
    cancelled: state.cancelled,
    categoryId: state.categoryId,
    title: state.title,
    completedAt: state.completedAt.getTime(),
  }
}

/**
 * Reads a stored receipt row as a completion receipt, tolerating the shared table.
 *
 * Rows written before `kind` existed are completions forever; category rows (written by
 * `category.syncApply`) return null so completion procedures never surface them.
 *
 * @param outcome - The raw `outcome` JSON of a `CompletionSyncReceipt` row.
 * @returns The completion receipt, or null for a category row.
 * @example readCompletionOutcome(row.outcome)
 */
function readCompletionOutcome(outcome: unknown): CompletionSyncReceipt | null {
  const parsed = SyncOutcomeSchema.parse(outcome)
  return parsed.kind === 'completion'
    ? CompletionSyncReceiptSchema.parse(parsed)
    : null
}

/** Builds a typed rejection without losing the observed server version needed for repair.
 * @example rejected(operation, 'conflict', current)
 */
function rejected(
  operation: CompletionSyncOperation,
  reason: NonNullable<CompletionSyncReceipt['reason']>,
  current: SyncState | undefined,
): CompletionSyncReceipt {
  return {
    operationId: operation.operationId,
    completionId: operation.completionId,
    revision: operation.revision,
    status: 'rejected',
    reason,
    projection: current ? projection(current) : null,
  }
}

/**
 * Applies one sync identity under the existing account/category lock.
 * Visible data, tombstone and immutable receipt commit in the same transaction.
 * Cancellation remains terminal even when it arrives before create or long after Undo.
 *
 * ```text
 * operation -> owner lock -> existing receipt? -> same digest: replay
 *                                            -> changed digest: conflict
 * no receipt -> validate/mutate identity -> effect + state + receipt in one TX
 * absent/active --cancel--> cancelled --new mutation--> still cancelled
 * transaction failure -> rollback all effects; retry the same operation identity
 * ```
 *
 * @param ownRevision - The revision that this Mac has given the line earlier in the same request.
 * @example await applySyncOperation(user.id, operation)
 */
async function applySyncOperation(
  userId: number,
  operation: CompletionSyncOperation,
  ownRevision = 0,
): Promise<CompletionSyncReceipt> {
  return runTransaction(async (tx) => {
    await lockCategoryOwner(tx, userId)
    const digest = digestOperation(operation)
    const receipt = await findStoredReceipt(tx, userId, operation.operationId)
    const [current] = await tx
      .select()
      .from(completionSyncStateTable)
      .where(
        and(
          eq(completionSyncStateTable.userId, userId),
          eq(completionSyncStateTable.completionId, operation.completionId),
        ),
      )
      .limit(1)
    if (receipt) {
      // Reusing an ID with other bytes is a conflict; the original evidence is immutable.
      const stored =
        receipt.payloadDigest === digest
          ? readCompletionOutcome(receipt.outcome)
          : null
      return stored ?? rejected(operation, 'conflict', current)
    }
    const outcome = await mutateSyncIdentity(tx, userId, operation, {
      current,
      ownRevision,
    })
    await tx.insert(syncReceiptTable).values({
      userId,
      operationId: operation.operationId,
      payloadDigest: digest,
      outcome,
    })
    return outcome
  })
}

/** Validates ownership/revision before changing the visible completion or terminal tombstone.
 * @example await mutateSyncIdentity(tx, userId, operation, { current, ownRevision: 0 })
 */
async function mutateSyncIdentity(
  tx: Transaction,
  userId: number,
  operation: CompletionSyncOperation,
  {
    current,
    ownRevision,
  }: { current: SyncState | undefined; ownRevision: number },
): Promise<CompletionSyncReceipt> {
  const applied = (state: SyncState): CompletionSyncReceipt => ({
    operationId: operation.operationId,
    completionId: operation.completionId,
    revision: operation.revision,
    status: 'applied',
    projection: projection(state),
  })
  if (current?.cancelled) return applied(current)
  if (operation.kind === 'cancel') {
    // A late Undo takes back the line that this Mac knew. When somebody has moved or corrected it since, the
    // person decides (#364).
    if (
      current &&
      // Nobody has changed a line with the first revision since it was finished.
      current.revision >
        Math.max(operation.expectedRemoteRevision, ownRevision, 1) &&
      !(await isStillTheSame(tx, userId, operation, current))
    )
      return rejected(operation, 'conflict', current)
    return applied(await cancelSyncIdentity(tx, userId, operation, current))
  }
  const rejection = rejectedRevision(operation, current)
  // A stale edit asking for exactly the state the dashboard already holds (a category delete moved
  // the record there too) has one possible outcome, so it converges instead of asking for a decision.
  if (
    rejection === 'conflict' &&
    current &&
    requestsCurrentState(operation, current)
  )
    return applied(current)
  if (rejection) return rejected(operation, rejection, current)
  if (
    operation.completedAt > Date.now() + FUTURE_TOLERANCE_MS ||
    !Number.isFinite(new Date(operation.completedAt).getTime())
  )
    return rejected(operation, 'invalid-time', current)
  if (!(await findOwnedCategory(userId, operation.categoryId, tx)))
    return rejected(operation, 'category-removed', current)
  const completedId = await writeVisibleCompletion(
    tx,
    userId,
    operation,
    current,
  )
  if (completedId === null) return rejected(operation, 'conflict', current)
  const next = await upsertSyncState(
    tx,
    {
      userId,
      completionId: operation.completionId,
      revision: operation.revision,
      cancelled: false,
      completedId,
      categoryId: operation.categoryId,
      title: operation.title,
      completedAt: new Date(operation.completedAt),
      originalCompletedAt:
        current?.originalCompletedAt ?? new Date(operation.originalCompletedAt),
      timezone: current?.timezone ?? operation.timezone,
      deviceId: current?.deviceId ?? operation.deviceId,
    },
    {
      revision: operation.revision,
      categoryId: operation.categoryId,
      title: operation.title,
      completedAt: new Date(operation.completedAt),
    },
    'sync.state',
  )
  return applied(next)
}

/** Persists a sync identity and its conflict update for {@link mutateSyncIdentity} and {@link cancelSyncIdentity}.
 * Throws when the transaction returns no state, keeping acknowledgements atomic.
 * @example const state = await upsertSyncState(tx, values, changes, 'sync.state')
 */
async function upsertSyncState(
  tx: Transaction,
  values: typeof completionSyncStateTable.$inferInsert,
  changes: Partial<typeof completionSyncStateTable.$inferInsert>,
  context: string,
): Promise<SyncState> {
  return requireRow(
    await tx
      .insert(completionSyncStateTable)
      .values(values)
      .onConflictDoUpdate({
        target: [
          completionSyncStateTable.userId,
          completionSyncStateTable.completionId,
        ],
        set: changes,
      })
      .returning(),
    context,
  )
}

/** Classifies a stale or missing remote revision before any visible completion mutation.
 * @example const reason = rejectedRevision(operation, current)
 */
function rejectedRevision(
  operation: CompletionSyncOperation,
  current: SyncState | undefined,
): 'conflict' | 'dependency' | null {
  if (current && operation.revision <= current.revision) return 'conflict'
  if ((current?.revision ?? 0) !== operation.expectedRemoteRevision)
    return 'conflict'
  if (!current && operation.kind !== 'create') return 'dependency'
  if (current && operation.kind === 'create') return 'conflict'
  return null
}

/**
 * Whether a relocate or time correction asks for the record's current dashboard state.
 *
 * Called by {@link mutateSyncIdentity} for a revision conflict only. A Mac that deleted a category
 * moves its records locally while the server's delete moves them too; the Mac's later relocate
 * then carries a stale revision but the same target, and accepting it loses nothing.
 *
 * @param operation - The incoming edit; creates and cancels never qualify.
 * @param current - The live sync state the conflict was judged against.
 * @returns
 * - true when category, title and time all equal the dashboard's and its revision is not past the edit's
 * - false otherwise, so a different target or a newer dashboard edit still asks for a decision
 * @example requestsCurrentState({ ...move, categoryId: 4 }, { ...state, categoryId: 4 }) // => true
 */
function requestsCurrentState(
  operation: CompletionSyncOperation,
  current: SyncState,
): boolean {
  return (
    (operation.kind === 'relocate' || operation.kind === 'correctTime') &&
    // A dashboard revision past the edit's own means other edits landed; the returned projection
    // would then cover local changes made after this edit was sent, so those still need a decision.
    current.revision <= operation.revision &&
    current.categoryId === operation.categoryId &&
    current.title === operation.title &&
    current.completedAt.getTime() === operation.completedAt
  )
}

/**
 * Whether a line still has the words, the time and the category that a Mac knew.
 *
 * The deletion of a category moves its lines too. That is no choice for one line, so the category that got them
 * counts as the same one.
 *
 * @example await isStillTheSame(tx, userId, operation, current) // => true after only its category was deleted
 */
async function isStillTheSame(
  tx: Transaction,
  userId: number,
  operation: CompletionSyncOperation,
  current: SyncState,
): Promise<boolean> {
  if (
    current.title !== operation.title ||
    current.completedAt.getTime() !== operation.completedAt
  )
    return false
  const passed = new Set<number>()
  let categoryId: number | undefined = operation.categoryId
  // Each step follows one deletion.
  while (categoryId !== undefined && !passed.has(categoryId)) {
    if (categoryId === current.categoryId) return true
    passed.add(categoryId)
    const [deletion] = await tx
      .select({ destinationId: categoryDeletionTable.destinationId })
      .from(categoryDeletionTable)
      .where(
        and(
          eq(categoryDeletionTable.userId, userId),
          eq(categoryDeletionTable.sourceId, categoryId),
        ),
      )
      .orderBy(desc(categoryDeletionTable.id))
      .limit(1)
    categoryId = deletion?.destinationId
  }
  return false
}

/** Creates or updates the visible owned record without adopting another import's identity.
 * @example const id = await writeVisibleCompletion(tx, userId, operation, current)
 */
async function writeVisibleCompletion(
  tx: Transaction,
  userId: number,
  operation: CompletionSyncOperation,
  current: SyncState | undefined,
): Promise<number | null> {
  let completedId = current?.completedId
  if (!current) {
    // A browser import may already own this UUID; never adopt or delete that legacy row.
    const [existing] = await tx
      .select({ id: completedTable.id })
      .from(completedTable)
      .where(
        and(
          eq(completedTable.userId, userId),
          eq(completedTable.localCompletionId, operation.completionId),
        ),
      )
      .limit(1)
    if (existing) return null
    const created = requireRow(
      await tx
        .insert(completedTable)
        .values({
          userId,
          categoryId: operation.categoryId,
          title: operation.title,
          completedAt: new Date(operation.completedAt),
          localCompletionId: operation.completionId,
        })
        .returning({ id: completedTable.id }),
      'sync.create',
    )
    completedId = created.id
  } else {
    if (!completedId) return null
    const updated = await tx
      .update(completedTable)
      .set({
        categoryId: operation.categoryId,
        title: operation.title,
        completedAt: new Date(operation.completedAt),
      })
      .where(
        and(
          eq(completedTable.id, completedId),
          eq(completedTable.userId, userId),
        ),
      )
      .returning({ id: completedTable.id })
    if (!updated.length) return null
  }
  return completedId ?? null
}

/** Commits a permanent tombstone even when cancellation reaches the server before its create.
 * @example const state = await cancelSyncIdentity(tx, userId, operation, current)
 */
async function cancelSyncIdentity(
  tx: Transaction,
  userId: number,
  operation: CompletionSyncOperation,
  current: SyncState | undefined,
): Promise<SyncState> {
  // A tombstone can precede create; no category/time validation can strand an eligible Undo.
  if (current?.completedId)
    await tx
      .delete(completedTable)
      .where(
        and(
          eq(completedTable.id, current.completedId),
          eq(completedTable.userId, userId),
        ),
      )
  const cancelled = await upsertSyncState(
    tx,
    {
      userId,
      completionId: operation.completionId,
      revision: Math.max(operation.revision, (current?.revision ?? 0) + 1),
      cancelled: true,
      completedId: null,
      categoryId: current?.categoryId ?? operation.categoryId,
      title: current?.title ?? operation.title,
      completedAt: current?.completedAt ?? new Date(operation.completedAt),
      originalCompletedAt:
        current?.originalCompletedAt ?? new Date(operation.originalCompletedAt),
      timezone: current?.timezone ?? operation.timezone,
      deviceId: current?.deviceId ?? operation.deviceId,
    },
    {
      cancelled: true,
      completedId: null,
      revision: Math.max(operation.revision, (current?.revision ?? 0) + 1),
    },
    'sync.cancel',
  )
  return cancelled
}

/** Applies a bounded batch independently so one invalid record cannot roll back other wins.
 * @example await call(syncApply, { operations }, { context })
 */
export const syncApply = authMiddleware
  .input(SyncApplyInputSchema)
  .output(SyncReceiptsOutputSchema)
  .handler(async ({ input, context }) => {
    const receipts: CompletionSyncReceipt[] = []
    /** The revision that each line has after an earlier operation of this request. So this Mac has made it itself. */
    const ownRevisions = new Map<string, number>()
    // Sequential transactions bound pool pressure; a timeout has an unknown outcome and is retried by identity.
    for (const operation of input.operations) {
      const receipt = await applySyncOperation(
        context.user.id,
        operation,
        ownRevisions.get(operation.completionId),
      )
      if (receipt.status === 'applied' && receipt.projection)
        ownRevisions.set(operation.completionId, receipt.projection.revision)
      receipts.push(receipt)
    }
    return { receipts }
  })

/** Resolves uncertain deliveries without mutating or rebinding their original payloads.
 * @example await call(syncReceipts, { operationIds }, { context })
 */
export const syncReceipts = authMiddleware
  .input(SyncReceiptsInputSchema)
  .output(SyncReceiptsOutputSchema)
  .handler(async ({ input, context }) => {
    return {
      receipts: await readStoredReceipts(
        context.user.id,
        input.operationIds,
        readCompletionOutcome,
      ),
    }
  })

/**
 * Reads the categories of a person and where the lines of the deleted ones went, in one statement.
 *
 * Two reads can lie on both sides of a deletion or of its Undo. Then a category is in neither answer, and the
 * Mac puts its lines into General.
 * @example await readCategorySnapshot(user.id) // => { categories: [general], deletions: [{ sourceId: 7, destinationId: 1 }] }
 */
async function readCategorySnapshot(userId: number) {
  const { rows } = await db.execute<{
    categories: unknown[]
    deletions: { sourceId: number; destinationId: number }[]
  }>(sql`
    SELECT
      (SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', id, 'name', name, 'color', color, 'isDefault', "isDefault", 'parentId', "parentId"
        ) ORDER BY "createdAt", id), '[]'::jsonb)
        FROM "Category" WHERE "userId" = ${userId}) AS categories,
      (SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'sourceId', "sourceId", 'destinationId', "destinationId"
        ) ORDER BY id), '[]'::jsonb)
        FROM "CategoryDeletion" WHERE "userId" = ${userId}) AS deletions
  `)
  const { categories, deletions } = requireRow(rows, 'sync.bootstrap')
  return {
    categories: categories.map((category) =>
      EditorCategorySchema.parse(category),
    ),
    deletions,
  }
}

/** Verifies canonical account identity and returns category/deletion data for local preparation.
 * Settings are deliberately absent: their hydrated remote Settings capability owns migration.
 * @example await call(syncBootstrap, undefined, { context })
 */
export const syncBootstrap = authMiddleware
  .output(SyncBootstrapOutputSchema)
  .handler(async ({ context }) => {
    // It makes the first category of a new account.
    await call(listCategories, undefined, { context })
    return {
      accountId: context.user.clerkId,
      ...(await readCategorySnapshot(context.user.id)),
    }
  })

/**
 * Reads the day total and requested identities in one PostgreSQL statement/snapshot.
 * UTC timestamp-without-zone columns are explicitly interpreted as UTC before bucketing.
 * @example await call(syncCheckpoint, { day: '2026-10-21', timezone: 'Asia/Tokyo', completionIds }, { context })
 */
export const syncCheckpoint = authMiddleware
  .input(SyncCheckpointInputSchema)
  .output(CountCheckpointSchema)
  .handler(async ({ input, context }) => {
    let timezone: string
    try {
      timezone = new Intl.DateTimeFormat('en-US', {
        timeZone: input.timezone,
      }).resolvedOptions().timeZone
    } catch {
      throw new ORPCError('BAD_REQUEST', { message: 'Choose a valid timezone' })
    }
    const { rows } = await db.execute<{
      total: number
      identities: Record<string, CompletionProjection | null>
    }>(sql`
      WITH entries AS (
        SELECT COALESCE("completedAt", "createdAt") AS instant FROM "Completed"
        WHERE "userId" = ${context.user.id} AND archived = false
        UNION ALL
        SELECT COALESCE("completedAt", "updatedAt") AS instant FROM "Todo"
        WHERE "userId" = ${context.user.id} AND completed = true
      ), total AS (
        SELECT count(*)::int AS count FROM entries
        WHERE ((instant AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date = ${input.day}::date
      ), requested AS (SELECT jsonb_array_elements_text(${JSON.stringify(input.completionIds)}::jsonb) AS id)
      SELECT (SELECT count FROM total) AS total,
        COALESCE(jsonb_object_agg(r.id, CASE WHEN s."completionId" IS NULL THEN NULL ELSE
          jsonb_build_object('completionId', s."completionId", 'revision', s.revision,
            'cancelled', s.cancelled, 'categoryId', s."categoryId", 'title', s.title,
            'completedAt', (extract(epoch FROM s."completedAt") * 1000)::bigint)
          END) FILTER (WHERE r.id IS NOT NULL), '{}'::jsonb) AS identities
      FROM requested r LEFT JOIN "CompletionSyncState" s
        ON s."userId" = ${context.user.id} AND s."completionId" = r.id
    `)
    const row = requireRow(rows, 'sync.checkpoint')
    return {
      day: input.day,
      timezone,
      total: row.total,
      identities: row.identities,
      fetchedAt: Date.now(),
    }
  })
