/**
 * Drizzle relations used by relational queries (`db.query.*`).
 *
 * Each `many()` needs its inverse `one()` so drizzle can resolve the join keys.
 *
 * @module db/relations
 */
import { relations } from 'drizzle-orm'

import { categoryTable } from './schema'

/** Category self-relations expose the same two-level graph to relational readers.
 * @example db.query.categoryTable.findMany({ with: { children: true } })
 */
export const categoryRelations = relations(categoryTable, ({ one, many }) => ({
  parent: one(categoryTable, {
    fields: [categoryTable.parentId, categoryTable.userId],
    references: [categoryTable.id, categoryTable.userId],
    relationName: 'categoryHierarchy',
  }),
  children: many(categoryTable, { relationName: 'categoryHierarchy' }),
}))
