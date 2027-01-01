import type { OfflineWorkspace } from '@corelive/desktop-contract/offline-workspace-v2'
import { describe, expect, test } from 'vitest'

import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { applySyncDetailAction, buildSyncDetails } from './syncDetails'
import { WorkspaceCommandError } from './WorkspaceCommandError'

const context = { now: 1_800_000_000_000, nextId: () => categoryUuid(900) }
const work = categoryUuid(2)

/** Bound two-category workspace whose Work category carries one declined marker. */
function withMarker(
  field: string,
  marker: {
    kind: 'conflict' | 'forbidden' | 'delete-blocked'
    localValue: string | null
    serverValue: string | null
  },
): OfflineWorkspace {
  const state = buildDeviceWorkspace({
    boundAccountId: 'account-a',
    categoryNames: ['General', 'Mine'],
  })
  state.binding!.declined[work] = { [field]: marker }
  return state
}

// Value: protects=Sync details actions never clear a row they cannot resolve; fails_when=an unresolved marker is cleared or a missing/informational row is silently accepted; why_new=service tests only drive the happy path of each action; seam=none; no_claim=happy-path merge results already covered by categorySync.test.ts
describe('applySyncDetailAction refusals keep the unresolved row', () => {
  test('refuses a row id that no longer exists with record-unavailable', () => {
    // Arrange
    const state = withMarker('name', {
      kind: 'conflict',
      localValue: 'Mine',
      serverValue: 'Theirs',
    })

    // Act
    const act = (): void =>
      applySyncDetailAction(
        state,
        { rowId: `${work}:color`, action: 'use-mac-value' },
        context,
      )

    // Assert
    expect(act).toThrow(WorkspaceCommandError)
    expect(state.binding!.declined[work]!.name!.kind).toBe('conflict')
  })

  test('refuses an informational marker kind that is not a Needs a look row', () => {
    // Arrange
    const state = withMarker('name', {
      kind: 'forbidden',
      localValue: 'Mine',
      serverValue: null,
    })

    // Act
    const act = (): void =>
      applySyncDetailAction(
        state,
        { rowId: `${work}:name`, action: 'keep-dashboard-value' },
        context,
      )

    // Assert
    expect(act).toThrow(WorkspaceCommandError)
    expect(state.binding!.declined[work]!.name!.kind).toBe('forbidden')
  })

  // Regression: try-again on a conflict row only cleared it.
  test('an action the page does not offer for the row is refused and leaves the marker', () => {
    // Arrange
    const state = withMarker('name', {
      kind: 'conflict',
      localValue: 'Mine',
      serverValue: 'Theirs',
    })

    // Act
    const act = (): void =>
      applySyncDetailAction(
        state,
        { rowId: `${work}:name`, action: 'try-again' },
        context,
      )

    // Assert
    expect(act).toThrow(WorkspaceCommandError)
    expect(state.binding!.declined[work]!.name).toEqual({
      kind: 'conflict',
      localValue: 'Mine',
      serverValue: 'Theirs',
    })
  })

  test('use-mac-value on a delete-blocked row is refused and leaves the marker', () => {
    // Arrange
    const state = withMarker('delete', {
      kind: 'delete-blocked',
      localValue: null,
      serverValue: 'Child',
    })

    // Act
    const act = (): void =>
      applySyncDetailAction(
        state,
        { rowId: `${work}:delete`, action: 'use-mac-value' },
        context,
      )

    // Assert
    expect(act).toThrow(WorkspaceCommandError)
    expect(state.binding!.declined[work]!.delete!.kind).toBe('delete-blocked')
  })

  test('choose-another-name without a name is refused and keeps the conflict', () => {
    // Arrange
    const state = withMarker('name', {
      kind: 'conflict',
      localValue: 'Mine',
      serverValue: 'Theirs',
    })

    // Act
    const act = (): void =>
      applySyncDetailAction(
        state,
        { rowId: `${work}:name`, action: 'choose-another-name' },
        context,
      )

    // Assert
    expect(act).toThrow(WorkspaceCommandError)
    expect(state.binding!.declined[work]!.name!.kind).toBe('conflict')
  })

  test('choose-another-name with an empty name is refused and keeps the conflict', () => {
    // Arrange
    const state = withMarker('name', {
      kind: 'conflict',
      localValue: 'Mine',
      serverValue: 'Theirs',
    })

    // Act
    const act = (): void =>
      applySyncDetailAction(
        state,
        { rowId: `${work}:name`, action: 'choose-another-name', name: '   ' },
        context,
      )

    // Assert
    expect(act).toThrow(WorkspaceCommandError)
    expect(state.binding!.declined[work]!.name!.kind).toBe('conflict')
  })
})

// Value: protects=Use Mac value writes the Mac value back; fails_when=wrong value written or marker kept; why_new=direct check of the reducer output; seam=none; no_claim=operation derivation
describe('applySyncDetailAction use-mac-value', () => {
  test('restores the Mac name, bumps the name revision and clears the row', () => {
    // Arrange
    const state = withMarker('name', {
      kind: 'conflict',
      localValue: 'Mine',
      serverValue: 'Theirs',
    })
    state.categories[1]!.name = 'Theirs'

    // Act
    applySyncDetailAction(
      state,
      { rowId: `${work}:name`, action: 'use-mac-value' },
      context,
    )

    // Assert
    expect(state.categories[1]!.name).toBe('Mine')
    expect(state.categories[1]!.fieldRevisions.name).toBe(1)
    expect(state.binding!.declined).toEqual({})
  })
})

// Regression: Sync details had no count of the recovery copies that exist now, so the page fell back to the migration summary's created-copy count
describe('buildSyncDetails recovery copies', () => {
  test('counts only the recovery copies still waiting to be restored', () => {
    // Arrange
    const state = buildDeviceWorkspace()
    const general = state.categories[0]!.id
    state.recoveryCopies.push(
      {
        id: categoryUuid(701),
        categoryId: general,
        text: 'Carried over from the earlier version',
        reason: 'From an older CoreLive version',
        createdAt: context.now,
      },
      {
        id: categoryUuid(702),
        categoryId: general,
        text: 'Added by an older build after the upgrade',
        reason: 'From an older CoreLive version',
        createdAt: context.now,
      },
      {
        id: categoryUuid(703),
        categoryId: general,
        text: 'Already restored',
        reason: 'From an older CoreLive version',
        createdAt: context.now,
        restoredTo: categoryUuid(800),
      },
    )

    // Act
    const details = buildSyncDetails(state)

    // Assert
    expect(details.recoveryCopyCount).toBe(2)
  })
})
