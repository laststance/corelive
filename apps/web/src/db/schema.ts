/**
 * Drizzle schema for CoreLive's PostgreSQL database.
 *
 * Mirrors the tables the original migrations built, byte-for-byte at the DDL
 * level (issue #195: zero DDL on application tables). Table/column/index/FK
 * names and the physical column order are pinned to the live schema so that
 * `pg_dump -s` of the pre-drizzle database and of `pnpm db:migrate` output are
 * identical. Change this file only together with a generated `drizzle/*.sql`.
 *
 * @module db/schema
 */
import type { SyncOutcome } from '@corelive/desktop-contract/category-sync'
import type { DashboardTheme } from '@corelive/desktop-contract/dashboard-appearance'
import type { CompletionSyncReceipt } from '@corelive/desktop-contract/offline-workspace'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'

/**
 * Builds a `timestamp(3)` column that Node reads and writes as a UTC `Date`.
 *
 * Every timestamp column in this schema is `timestamp(3) without time zone`
 * holding UTC wall-clock values, exactly what the previous ORM stored. `mode: 'date'`
 * makes the builder layer serialize with `toISOString()` (UTC) so the column
 * never depends on the server's `TZ`.
 *
 * @param name - Physical column name, e.g. `"createdAt"`.
 * @returns A column builder to be finished with `.notNull()` / `.default()`.
 * @example
 * const completedAt = timestampColumn('completedAt') // nullable timestamp(3)
 */
const timestampColumn = (name: string) =>
  timestamp(name, { precision: 3, mode: 'date' })

/**
 * Builds the `createdAt` column: `timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`, stamped in UTC by the app.
 *
 * `CURRENT_TIMESTAMP` (not `now()`) is what the original migrations wrote, and
 * `pg_dump` prints the two differently. The DB default still exists for raw SQL
 * and old rows, but Drizzle's insert path fills the column with `new Date()`
 * first (`$defaultFn` takes precedence and is runtime-only, so `drizzle-kit`
 * sees no DDL change). Without it the DB would cast `CURRENT_TIMESTAMP`
 * (a `timestamptz`) to `timestamp(3)` in the SESSION time zone, shifting every
 * new row by the session's UTC offset on a non-UTC connection; the previous ORM
 * always stamped UTC app-side.
 *
 * @returns A finished, not-null column builder that stamps `new Date()`.
 * @example
 * createdAt: createdAtColumn()
 */
const createdAtColumn = () =>
  timestampColumn('createdAt')
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull()
    .$defaultFn(() => new Date())

/**
 * Builds the `updatedAt` column with `@updatedAt`-style semantics (stamped on insert and on every update).
 *
 * The column is `NOT NULL` with no DB default, so `$onUpdate` also fills it on
 * insert (drizzle-orm applies `onUpdateFn` on insert when the column has no
 * default) and on every `update()` / `onConflictDoUpdate()`. Runtime only, no DDL.
 *
 * @returns A finished, not-null column builder that stamps `new Date()`.
 * @example
 * updatedAt: updatedAtColumn()
 */
const updatedAtColumn = () =>
  timestampColumn('updatedAt')
    .notNull()
    .$onUpdate(() => new Date())

export const userTable = pgTable(
  'User',
  {
    id: serial('id').primaryKey(),
    clerkId: text('clerkId').notNull(),
    email: text('email'),
    name: text('name'),
    bio: text('bio'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('User_clerkId_key').on(table.clerkId),
    uniqueIndex('User_email_key').on(table.email),
  ],
)

/**
 * Accounts that were deleted, by their random Clerk ID and nothing else.
 *
 * A Mac or a tab can stay signed in for about a minute after the deletion, and the first request of an
 * unknown account creates it. This table is what keeps such a request from bringing the account back.
 */
export const deletedAccountTable = pgTable('DeletedAccount', {
  clerkId: text('clerkId').primaryKey(),
  deletedAt: timestampColumn('deletedAt')
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull()
    .$defaultFn(() => new Date()),
})

/** One confirmed dashboard preference per authenticated owner; absence preserves a never-initialized account. */
export const dashboardAppearanceTable = pgTable(
  'DashboardAppearance',
  {
    userId: integer('userId').primaryKey(),
    theme: text('theme').$type<DashboardTheme>().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [userTable.id],
      name: 'DashboardAppearance_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
)

export const categoryTable = pgTable(
  'Category',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    userId: integer('userId').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    // Plain text with no CHECK constraint: a stored color can sit outside the API palette, so readers cast explicitly.
    color: text('color').default('blue').notNull(),
    isDefault: boolean('isDefault').default(false).notNull(),
    parentId: integer('parentId'),
  },
  (table) => [
    uniqueIndex('Category_id_userId_key').on(table.id, table.userId),
    uniqueIndex('Category_root_name_userId_key')
      .on(table.name, table.userId)
      .where(sql`${table.parentId} IS NULL`),
    uniqueIndex('Category_child_name_parent_userId_key')
      .on(table.name, table.parentId, table.userId)
      .where(sql`${table.parentId} IS NOT NULL`),
    index('Category_userId_parentId_idx').on(table.userId, table.parentId),
    check(
      'Category_not_self_parent_check',
      sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`,
    ),
    check(
      'Category_default_is_root_check',
      sql`NOT ${table.isDefault} OR ${table.parentId} IS NULL`,
    ),
    foreignKey({
      columns: [table.parentId, table.userId],
      foreignColumns: [table.id, table.userId],
      name: 'Category_parent_owner_fkey',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [userTable.id],
      name: 'Category_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
)

export const todoTable = pgTable(
  'Todo',
  {
    id: serial('id').primaryKey(),
    text: varchar('text', { length: 255 }).notNull(),
    completed: boolean('completed').default(false).notNull(),
    notes: text('notes'),
    userId: integer('userId').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    order: integer('order'),
    categoryId: integer('categoryId').notNull(),
    completedAt: timestampColumn('completedAt'),
  },
  (table) => [
    index('Todo_categoryId_idx').on(table.categoryId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [userTable.id],
      name: 'Todo_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [categoryTable.id],
      name: 'Todo_categoryId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
)

export const completedTable = pgTable(
  'Completed',
  {
    id: serial('id').primaryKey(),
    archived: boolean('archived').default(false).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    userId: integer('userId').notNull(),
    categoryId: integer('categoryId').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    completedAt: timestampColumn('completedAt'),
    localCompletionId: text('localCompletionId'),
  },
  (table) => [
    index('Completed_categoryId_idx').on(table.categoryId),
    uniqueIndex('Completed_userId_localCompletionId_key').on(
      table.userId,
      table.localCompletionId,
    ),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [userTable.id],
      name: 'Completed_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [categoryTable.id],
      name: 'Completed_categoryId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
)

/** Durable sync identity/tombstone; retained until its account is deleted. */
export const completionSyncStateTable = pgTable(
  'CompletionSyncState',
  {
    userId: integer('userId')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    completionId: text('completionId').notNull(),
    revision: integer('revision').notNull(),
    cancelled: boolean('cancelled').notNull().default(false),
    completedId: integer('completedId').references(() => completedTable.id, {
      onDelete: 'set null',
    }),
    categoryId: integer('categoryId').notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    completedAt: timestampColumn('completedAt').notNull(),
    originalCompletedAt: timestampColumn('originalCompletedAt').notNull(),
    timezone: text('timezone').notNull(),
    deviceId: text('deviceId').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.completionId] }),
    index('CompletionSyncState_userId_categoryId_idx').on(
      table.userId,
      table.categoryId,
    ),
    uniqueIndex('CompletionSyncState_completedId_key').on(table.completedId),
  ],
)

/**
 * Immutable operation evidence prevents replay after response loss or late cancellation.
 *
 * One physical table (`CompletionSyncReceipt`, EA6: never renamed, no backfill) holds completion and
 * category receipts. Completion rows predate `kind` and stay without it; the tolerant
 * `SyncOutcomeSchema` reads a missing `kind` as `completion`.
 */
export const syncReceiptTable = pgTable(
  'CompletionSyncReceipt',
  {
    userId: integer('userId')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    operationId: text('operationId').notNull(),
    payloadDigest: text('payloadDigest').notNull(),
    outcome: jsonb('outcome')
      .$type<SyncOutcome | CompletionSyncReceipt>()
      .notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.operationId] })],
)

/** A `User` row as read from the database (the shape `authMiddleware` puts on the oRPC context). */
export type User = typeof userTable.$inferSelect

/** Account-owned deletion receipts let every browser/desktop host rescue its own unsaved draft.
 * Category IDs deliberately have no foreign key: the source has already been deleted.
 */
export const categoryDeletionTable = pgTable(
  'CategoryDeletion',
  {
    id: serial('id').primaryKey(),
    userId: integer('userId')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    sourceId: integer('sourceId').notNull(),
    destinationId: integer('destinationId').notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('CategoryDeletion_userId_id_idx').on(table.userId, table.id),
    uniqueIndex('CategoryDeletion_sourceId_key').on(table.sourceId),
    check(
      'CategoryDeletion_distinct_categories_check',
      sql`${table.sourceId} > 0 AND ${table.destinationId} > 0 AND ${table.sourceId} <> ${table.destinationId}`,
    ),
  ],
)
