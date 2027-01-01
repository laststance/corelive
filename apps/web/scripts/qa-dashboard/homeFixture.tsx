import { ORPCError, os } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { z } from 'zod'

import { DashboardContent } from '@/app/(account)/(main)/home/_components/DashboardContent'
import MainLayout from '@/app/(account)/(main)/layout'
import SettingsPage from '@/app/(account)/(main)/settings/page'
import { SkillTreeView } from '@/app/(account)/(main)/skill-tree/SkillTreeView'
import {
  CATEGORY_DELETE_NOT_FOUND_REASON,
  CreateCategorySchema,
  type DeletedCategory,
  DeletedCategorySchema,
  UpdateCategorySchema,
  type CategoryWithCount,
} from '@/server/schemas/category'

import { createAccount, type FixtureCategory } from './accountFixture'
import { createActivityFixture } from './activityFixture'
import { createAppearanceFixture } from './appearanceFixture'
import { installFixtureHistoryNotifications } from './navigation'
import { createSkillTreeFixture } from './skillTreeFixture'

/** Synthetic user id shared by every seeded category; never a real account. */
const SYNTHETIC_USER_ID = 1

/** oRPC endpoint prefix the browser client posts to (`create-client.ts`). */
const ORPC_PREFIX = '/api/orpc'
/** How long `?network=slow` holds every answer. */
const SLOW_ANSWER_MS = 8000
/** The categories of the small default account. */
const DEFAULT_CATEGORIES: FixtureCategory[] = [
  { id: 1, name: 'General', color: 'blue' },
  { id: 2, name: 'Reading', color: 'green' },
]
const installedHomeWindows = new WeakSet<Window>()

/**
 * How the fake `category.delete` answers, chosen with `?delete=` so headless QA can
 * capture each dialog state without a server: `ok` deletes, `pending` holds the
 * request until `window.__homeFixture.release()`, `destination-gone` and
 * `source-gone` fail with the matching `NOT_FOUND` reason.
 */
type DeleteMode = 'ok' | 'pending' | 'destination-gone' | 'source-gone'

/**
 * Builds one seeded category row with the list endpoint's shape. The first one cannot be deleted.
 * @returns A category row as `category.list` returns it.
 * @example seedCategory({ id: 2, name: 'Reading', color: 'green' }) // => { id: 2, name: 'Reading', … }
 */
function seedCategory({
  id,
  name,
  color,
  parentId,
}: FixtureCategory): CategoryWithCount {
  const createdAt = new Date('2026-11-01T09:00:00.000Z')
  return {
    id,
    name,
    color,
    isDefault: id === 1,
    parentId: parentId ?? null,
    userId: SYNTHETIC_USER_ID,
    createdAt,
    updatedAt: createdAt,
    recordCount: 0,
    completionCount: 0,
    _count: { todos: 0 },
  }
}

/**
 * Reads the requested delete behavior from the page URL.
 * @param value - The raw `?delete=` value.
 * @returns A known {@link DeleteMode}; anything else is `ok`.
 * @example toDeleteMode('pending') // => 'pending'
 */
function toDeleteMode(value: string | null): DeleteMode {
  if (
    value === 'pending' ||
    value === 'destination-gone' ||
    value === 'source-gone'
  )
    return value
  return 'ok'
}

/**
 * Picks the page that the shared layout shows for `?view=`.
 * @example renderPage('skill-tree') // => <SkillTreeView />
 */
function renderPage(view: string | null): React.ReactNode {
  if (view === 'skill-tree') return <SkillTreeView />
  if (view === 'appearance') return <SettingsPage />
  return <DashboardContent />
}

/**
 * Routes the browser's `/api/orpc` calls to an in-page fake router and renders the Dashboard
 * with its sidebar, activity and journal, so the `?view=home` QA page needs no sign-in or database.
 * Called by `main.tsx` before the first render.
 * @param parameters - The page's query string (`delete=` picks the delete behavior).
 * @returns The Home element, current pending delete count, and teardown for its browser globals.
 * @throws If the window already has an active fixture or a browser global cannot be overridden.
 * @example
 * const { element, uninstall } = installHomeFixture(new URLSearchParams('delete=pending'))
 */
export function installHomeFixture(parameters: URLSearchParams): {
  element: React.JSX.Element
  readonly pendingDeleteCount: number
  uninstall: () => void
} {
  if (installedHomeWindows.has(window)) {
    throw new Error('The Home QA fixture is already installed in this window')
  }
  const deleteMode = toDeleteMode(parameters.get('delete'))
  const network = parameters.get('network')
  const view = parameters.get('view')
  const account = createAccount(parameters.get('activity'))
  const categories = new Map(
    (account?.categories ?? DEFAULT_CATEGORIES).map((category) => [
      category.id,
      seedCategory(category),
    ]),
  )
  const activity = createActivityFixture(
    categories,
    parameters,
    account?.sessions,
  )
  const pendingDeletes = new Set<() => void>()
  let installed = true
  const resumeDeleteWaiters = (): void => {
    for (const resume of pendingDeletes) resume()
    pendingDeletes.clear()
  }
  // Numbers never come again, like the ones of the database.
  let lastCategoryId = Math.max(...categories.keys())
  const takeCategoryId = (): number => (lastCategoryId += 1)
  let lastReceiptId = 0
  const takeReceiptId = (): number => (lastReceiptId += 1)
  /** Refuses a name that stands at the same place already, like the server. */
  const refuseTakenName = (
    name: string,
    parentId: number | null,
    ownId?: number,
  ): void => {
    for (const category of categories.values())
      if (
        category.id !== ownId &&
        category.name === name &&
        category.parentId === parentId
      )
        throw new ORPCError('CONFLICT', {
          message: `Category "${name}" already exists`,
        })
  }
  const router = {
    category: {
      list: os.handler(() => ({
        categories: [...categories.values()].map((category) => ({
          ...category,
          recordCount: activity.countCategoryRecords(category.id),
          // Every fixture record is a finished one, so both counts match.
          completionCount: activity.countCategoryRecords(category.id),
        })),
      })),
      create: os.input(CreateCategorySchema).handler(({ input }) => {
        refuseTakenName(input.name, input.parentId ?? null)
        const created = seedCategory({
          id: takeCategoryId(),
          name: input.name,
          color:
            input.color ??
            categories.get(input.parentId ?? -1)?.color ??
            'blue',
          parentId: input.parentId ?? undefined,
        })
        categories.set(created.id, { ...created, createdAt: new Date() })
        return created
      }),
      update: os
        .input(
          z.object({
            id: z.number().int().positive(),
            data: UpdateCategorySchema,
          }),
        )
        .handler(({ input }) => {
          const existing = categories.get(input.id)
          if (!existing)
            throw new ORPCError('NOT_FOUND', { message: 'Category not found' })
          const updated = { ...existing, ...input.data }
          refuseTakenName(updated.name, updated.parentId, input.id)
          categories.set(input.id, updated)
          return updated
        }),
      delete: os
        .input(
          z.object({
            id: z.number().int().positive(),
            targetCategoryId: z.number().int().positive().optional(),
          }),
        )
        .handler(async ({ input }) => {
          // Each mode reproduces one server answer the dialog must handle.
          if (deleteMode === 'pending' && installed)
            await new Promise<void>((resolve) => {
              pendingDeletes.add(resolve)
            })
          // Teardown wakes waiters so they can reject without changing fixture data.
          if (!installed)
            throw new ORPCError('CLIENT_CLOSED_REQUEST', {
              message: 'The Home QA fixture was uninstalled',
            })
          const source = categories.get(input.id)
          const destinationId = input.targetCategoryId ?? 1
          if (deleteMode === 'source-gone' || !source)
            throw new ORPCError('NOT_FOUND', {
              message: 'Category not found',
              data: { reason: CATEGORY_DELETE_NOT_FOUND_REASON.source },
            })
          if (source.isDefault)
            throw new ORPCError('FORBIDDEN', {
              message: 'Cannot delete the default category',
            })
          if (source.id === destinationId)
            throw new ORPCError('BAD_REQUEST', {
              message: 'Choose a different destination category',
            })
          if (
            deleteMode === 'destination-gone' ||
            !categories.has(destinationId)
          )
            throw new ORPCError('NOT_FOUND', {
              message: 'Destination category not found',
              data: { reason: CATEGORY_DELETE_NOT_FOUND_REASON.destination },
            })
          const childIds = [...categories.values()]
            .filter((category) => category.parentId === source.id)
            .map((category) => category.id)
          for (const childId of childIds)
            categories.set(childId, {
              ...categories.get(childId)!,
              parentId: null,
            })
          const lineIds = activity.moveCategoryRecords(source.id, destinationId)
          categories.delete(source.id)
          return {
            success: true as const,
            movedToCategoryId: destinationId,
            promotedCategoryIds: childIds,
            deleted: {
              receiptId: takeReceiptId(),
              id: source.id,
              name: source.name,
              color: source.color,
              parentId: source.parentId,
              createdAt: source.createdAt,
              destinationId,
              childIds,
              skillIds: [],
              todoIds: [],
              lines: lineIds.map((id): [number, null] => [id, null]),
              lineCount: lineIds.length,
            } satisfies DeletedCategory,
          }
        }),
      restore: os.input(DeletedCategorySchema).handler(({ input }) => {
        refuseTakenName(input.name, input.parentId)
        categories.set(input.id, {
          ...seedCategory({
            id: input.id,
            name: input.name,
            color: input.color,
            parentId: input.parentId ?? undefined,
          }),
          createdAt: input.createdAt,
        })
        for (const childId of input.childIds) {
          const child = categories.get(childId)
          if (child) categories.set(childId, { ...child, parentId: input.id })
        }
        // The list shows them in the order of the map.
        const ordered = [...categories].sort(([left], [right]) => left - right)
        categories.clear()
        for (const [id, category] of ordered) categories.set(id, category)
        const lineIds = new Set(input.lines.map(([id]) => id))
        return {
          name: input.name,
          lineCount: activity.putLinesInto(input.id, lineIds),
          lines: input.lines,
        }
      }),
    },
    completed: activity.completed,
    dashboardAppearance: createAppearanceFixture(),
    skillTree: createSkillTreeFixture(categories, parameters),
  }
  const handler = new RPCHandler(router)
  const realFetch = window.fetch
  const fixtureFetch: typeof realFetch = async (input, init) => {
    const request = new Request(input, init)
    // Only the app's own oRPC endpoint is faked; everything else is a real request.
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith(ORPC_PREFIX))
      return realFetch.call(window, input, init)
    if (network === 'fail') return new Response('Unavailable', { status: 503 })
    if (network === 'slow')
      await new Promise((resolve) => setTimeout(resolve, SLOW_ANSWER_MS))
    // The Vite server answers the theme of the Settings view, so two browsers can share one account.
    if (
      view === 'appearance' &&
      pathname.startsWith(`${ORPC_PREFIX}/dashboardAppearance`)
    )
      return realFetch.call(window, input, init)
    const { matched, response } = await handler.handle(request, {
      prefix: ORPC_PREFIX,
    })
    return matched ? response : new Response('Not found', { status: 404 })
  }
  const previousGlobals = ['fetch', '__homeFixture'].map((key) => ({
    key,
    descriptor: Object.getOwnPropertyDescriptor(window, key),
  }))
  // Install history first so a failed fallback never changes fetch or the delete controls.
  const restoreHistory = installFixtureHistoryNotifications()
  const restoreGlobals = (): void => {
    restoreHistory?.()
    for (const { key, descriptor } of previousGlobals) {
      if (descriptor) Object.defineProperty(window, key, descriptor)
      else Reflect.deleteProperty(window, key)
    }
  }
  try {
    Object.defineProperty(window, '__homeFixture', {
      configurable: true,
      value: { release: resumeDeleteWaiters },
    })
    window.fetch = fixtureFetch
  } catch (error) {
    restoreGlobals()
    throw error
  }
  installedHomeWindows.add(window)
  return {
    get pendingDeleteCount() {
      return pendingDeletes.size
    },
    element: <MainLayout>{renderPage(view)}</MainLayout>,
    uninstall: (): void => {
      if (!installed) return
      installed = false
      resumeDeleteWaiters()
      // Vitest's window accessor keeps the assigned fetch value separately from its descriptor.
      window.fetch = realFetch
      restoreGlobals()
      installedHomeWindows.delete(window)
    },
  }
}
