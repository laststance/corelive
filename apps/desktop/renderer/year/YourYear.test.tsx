// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import type {
  FinishedDay,
  FinishedYear,
  OfflineEditorAPI,
} from '@corelive/desktop-contract/offline-editor-api'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { UserSettingsStateSchema } from '@corelive/desktop-contract/settings'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DurableEditorStore } from '../editor/DurableEditorStore'
import { NativeEditor } from '../NativeEditor'

type Ready = Extract<OfflineEditorSnapshot, { phase: 'ready' }>
const GENERAL = '00000000-0000-4000-8000-0000000000a1'
const INVOICES = '00000000-0000-4000-8000-0000000000a2'
const stores: DurableEditorStore[] = []

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval'],
    now: new Date('2026-12-31T05:00:00Z'), // 14:00 in Tokyo
  })
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    timeZone: 'Asia/Tokyo',
  } as Intl.ResolvedDateTimeFormatOptions)
  // The pane of a window that is 480 px wide.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(430)
})
afterEach(() => {
  cleanup()
  for (const store of stores.splice(0)) store.disconnect()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const category = (id: string, name: string, parentId: string | null = null) =>
  ({
    id,
    name,
    color: 'blue',
    parentId,
    isDefault: id === GENERAL,
    removed: false,
    historical: false,
    notesOnly: false,
    file: null,
    fieldRevisions: { name: 0, color: 0, parentLocalId: 0 },
  }) as const

/** A finished line as main answers it.
 * @example finished(1, 'Send the invoice', '2026-12-31T05:05:00Z')
 */
const finished = (
  n: number,
  title: string | null,
  at: string,
  categoryId: string | null = GENERAL,
): FinishedDay['lines'][number] => ({
  id: `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  title,
  completedAt: Date.parse(at),
  timezone: 'Asia/Tokyo',
  categoryId,
})

/** Mounts LiveEditor with a preload that answers from a list of days; no worker and no file is involved.
 * @example const editor = mountEditor({ '2026-12-31': [finished(1, 'Call Ann', '2026-12-31T05:00:00Z')] })
 */
function mountEditor(
  days: Record<string, FinishedDay['lines']>,
  {
    sync = 'local-only',
    opensEarly = false,
    isNotesOnly = false,
  }: {
    sync?: Ready['sync']['state']
    opensEarly?: boolean
    isNotesOnly?: boolean
  } = {},
) {
  const listeners = {
    changed: new Set<(snapshot: OfflineEditorSnapshot) => void>(),
    shown: new Set<(requestId?: string) => void>(),
    revealed: new Set<() => void>(),
    openYear: new Set<(canClose: boolean) => void>(),
  }
  const listen =
    <T,>(set: Set<T>) =>
    (listener: T): (() => void) => {
      set.add(listener)
      return () => void set.delete(listener)
    }
  let snapshot: Ready = {
    phase: 'ready',
    generation: 1,
    sync: {
      state: sync,
      waitingCount: 0,
      lastSyncedAt: null,
      boundEmail: null,
    },
    workspace: {
      ownerId: 'device',
      revision: 1,
      selectedCategoryId: GENERAL,
      categories: [
        { ...category(GENERAL, 'General'), notesOnly: isNotesOnly },
        category(INVOICES, 'Invoices', GENERAL),
      ],
      preferences: {
        revision: 0,
        theme: 'light',
        settings: UserSettingsStateSchema.parse({}),
      },
      draft: {
        revision: 0,
        rows: [{ id: '00000000-0000-4000-8000-000000000001', text: 'Draft' }],
      },
      pendingCount: 0,
      blockedCount: 0,
      dailyLines: { categoryId: null, lines: [] },
      recentUndo: [],
      eligibleUndoCount: 0,
      checkpoint: null,
      today: {
        day: '2026-12-31',
        timezone: 'Asia/Tokyo',
        total: 0,
        deviceTotal: 0,
        scope: 'device',
        stale: true,
        confirmedAt: null,
        lastAccountTotal: null,
      },
      nextClearAt: null,
      nextUndoAt: null,
      categoryMoves: {},
      binding: null,
      recoveryCopyCount: 0,
      needsALookCount: 0,
    },
  }
  const year = vi.fn<OfflineEditorAPI['year']>(
    async (): Promise<FinishedYear> => ({
      days: Object.entries(days)
        .sort(([left], [right]) => (left < right ? -1 : 1))
        .map(([day, lines]) => ({ day, count: lines.length })),
      total: Object.values(days).flat().length,
      isArchiveUnreadable: false,
    }),
  )
  const yearDay = vi.fn<OfflineEditorAPI['yearDay']>(
    async (_generation, { day, offset, limit }): Promise<FinishedDay> => ({
      total: days[day]?.length ?? 0,
      lines: (days[day] ?? []).slice(offset, offset + limit),
      isArchiveUnreadable: false,
    }),
  )
  const host = {
    version: 1,
    snapshot: async () => {
      // Main sends a waiting wish as soon as the page asks for its first snapshot.
      if (opensEarly) for (const listener of listeners.openYear) listener(false)
      return snapshot
    },
    year,
    yearDay,
    draft: async () => ({
      categoryId: GENERAL,
      draft: snapshot.workspace.draft,
    }),
    command: vi.fn<OfflineEditorAPI['command']>(async () => ({
      ok: false,
      reason: 'storage-failed',
    })),
    retry: async () => undefined,
    details: async () => ({ total: 0, records: [] }),
    finishedLine: async () => null,
    undoHistory: async () => ({
      total: 0,
      completions: [],
      waitingIds: [],
      openedCount: 0,
    }),
    recoveryCopies: async () => ({ total: 0, copies: [] }),
    signIn: async () => undefined,
    openSettings: async () => undefined,
    openDocumentation: async () => undefined,
    showFiles: async () => undefined,
    syncDetails: async () => ({
      rows: [],
      history: [],
      migrationSummary: null,
      preservedBackups: [],
      dashboardOnlyCount: 0,
      recoveryCopyCount: 0,
    }),
    copyWriting: async () => true,
    export: async () => true,
    previewRecovery: async () => {
      throw new Error('No recovery in this test')
    },
    recover: async () => true,
    replyFlush: async () => true,
    subscribe: listen(listeners.changed),
    onFlush: () => () => undefined,
    onShown: listen(listeners.shown),
    onFileOpened: () => () => undefined,
    onRevealed: listen(listeners.revealed),
    onOpenYear: listen(listeners.openYear),
    onOpenDetails: () => () => undefined,
  } satisfies OfflineEditorAPI
  const api: LiveEditorAPI = {
    workspace: host,
    update: {
      read: async () => null,
      download: async () => true,
      restart: async () => true,
      dismiss: async () => undefined,
      onChanged: () => () => undefined,
    },
    place: {
      read: async () => ({ needsMove: false, isMoving: false, message: null }),
      move: async () => undefined,
      onChanged: () => () => undefined,
    },
    window: {
      close: async () => undefined,
      getOpacity: async () => 1,
      getShortcut: async () => 'Alt+Space',
      setOpacity: async () => undefined,
      getBounds: async () => null,
      setBounds: async () => undefined,
    },
  } as unknown as LiveEditorAPI
  const store = new DurableEditorStore(host)
  stores.push(store)
  render(<NativeEditor api={api} store={store} />)
  return {
    host,
    workspace: () => snapshot.workspace,
    /** A command was saved, so main publishes the next revision. */
    publish: async (): Promise<void> =>
      act(async () => {
        snapshot = {
          ...snapshot,
          sequence: (snapshot.sequence ?? 0) + 1,
          workspace: {
            ...snapshot.workspace,
            revision: snapshot.workspace.revision + 1,
          },
        }
        for (const listener of listeners.changed) listener(snapshot)
      }),
    /** View ▸ Your Year; main lets the key close the year only when LiveEditor is in front. */
    chooseYourYear: async (canClose = true): Promise<void> =>
      act(async () => {
        for (const listener of listeners.openYear) listener(canClose)
      }),
    /** Main shows the window because someone asked for it. */
    reveal: async (): Promise<void> =>
      act(async () => {
        for (const listener of listeners.shown) listener()
        for (const listener of listeners.revealed) listener()
      }),
  }
}

/** Opens the view with the button in the header.
 * @example const user = await openYear()
 */
async function openYear() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(await screen.findByRole('button', { name: 'Your year' }))
  await screen.findByRole('group', { name: /^Finished lines by day/ })
  return user
}

test('without an account, one finished line makes today warm and stands below with its time and category', async () => {
  // Arrange
  mountEditor({
    '2026-12-31': [
      finished(1, 'Send the invoice', '2026-12-31T04:07:00Z', INVOICES),
    ],
  })

  // Act
  await openYear()

  // Assert
  expect(
    await screen.findByText('1 finished line', { selector: 'h2 + p' }),
  ).toBeVisible()
  expect(screen.getByText('In the last 365 days, on this Mac.')).toBeVisible()
  const today = screen.getByRole('button', {
    name: 'December 31, 2026, 1 finished line',
  })
  expect(today).toHaveAttribute('aria-pressed', 'true')
  expect(today.style.backgroundColor).toBe('var(--hm-1)')
  expect(
    screen.getByRole('heading', { name: 'Today, December 31, 2026' }),
  ).toBeVisible()
  const line = await screen.findByRole('listitem')
  expect(within(line).getByText('13:07')).toBeVisible()
  expect(within(line).getByText('Send the invoice')).toBeVisible()
  expect(within(line).getByText('General / Invoices')).toBeVisible()
})

test('without a finished line, the view says how to finish the first one and leads to the note', async () => {
  // Arrange
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh')
  mountEditor({})
  const user = await openYear()
  expect(
    await screen.findByText(
      'Write a line and press ⌘ return. It shows up here.',
    ),
  ).toBeVisible()
  expect(screen.queryByText('0 finished lines')).toBeNull()

  // Act
  await user.click(screen.getByRole('button', { name: 'Write a line' }))

  // Assert
  expect(screen.getByRole('textbox', { name: 'Write one thing' })).toHaveFocus()
  expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
})

test('the color of a day follows its number of lines, and a day without one is a rest day', async () => {
  // Arrange
  const lines = (count: number) =>
    Array.from({ length: count }, (_, n) =>
      finished(n, `Line ${n}`, '2026-12-01T03:00:00Z'),
    )
  mountEditor({
    '2026-12-01': lines(1),
    '2026-12-02': lines(3),
    '2026-12-03': lines(6),
    '2026-12-04': lines(7),
  })

  // Act
  await openYear()

  // Assert
  const color = async (name: string): Promise<string> =>
    (await screen.findByRole('button', { name })).style.backgroundColor
  expect(await color('November 30, 2026, rest day')).toBe('var(--hm-0)')
  expect(await color('December 1, 2026, 1 finished line')).toBe('var(--hm-1)')
  expect(await color('December 2, 2026, 3 finished lines')).toBe('var(--hm-2)')
  expect(await color('December 3, 2026, 6 finished lines')).toBe('var(--hm-3)')
  expect(await color('December 4, 2026, 7 finished lines')).toBe('var(--hm-4)')
})

test('nothing is read about the year while it is closed, also when a line is finished', async () => {
  // Arrange
  const { host, publish } = mountEditor({})
  await screen.findByRole('textbox', { name: 'Write one thing' })

  // Act
  await publish()

  // Assert
  expect(host.year).not.toHaveBeenCalled()
  expect(host.yearDay).not.toHaveBeenCalled()
})

test('a line that is undone or gets another time leaves its day at once', async () => {
  // Arrange
  const days: Record<string, FinishedDay['lines']> = {
    '2026-12-31': [
      finished(1, 'Undone later', '2026-12-31T04:00:00Z'),
      finished(2, 'Was yesterday', '2026-12-31T03:00:00Z'),
    ],
  }
  const { publish } = mountEditor(days)
  await openYear()
  expect(await screen.findByText('Undone later')).toBeVisible()

  // Act
  days['2026-12-31'] = []
  days['2026-12-30'] = [finished(2, 'Was yesterday', '2026-12-30T03:00:00Z')]
  await publish()

  // Assert
  expect(
    await screen.findByText('Lines you finish today show up here.'),
  ).toBeVisible()
  expect(screen.queryByText('Undone later')).toBeNull()
  expect(
    screen.getByRole('button', { name: 'December 30, 2026, 1 finished line' }),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'December 31, 2026, rest day' }),
  ).toBeVisible()
})

test('the arrow keys open the days before and after, Enter goes to the lines and Escape to the note', async () => {
  // Arrange
  mountEditor({
    '2026-12-24': [finished(1, 'Wrapped the presents', '2026-12-24T03:00:00Z')],
    '2026-12-31': [finished(2, 'Send the invoice', '2026-12-31T04:00:00Z')],
  })
  const user = await openYear()
  const today = await screen.findByRole('button', {
    name: 'December 31, 2026, 1 finished line',
  })
  act(() => today.focus())

  // Act / Assert
  await user.keyboard('{ArrowLeft}')
  expect(
    screen.getByRole('button', { name: 'December 24, 2026, 1 finished line' }),
  ).toHaveFocus()
  expect(await screen.findByText('Wrapped the presents')).toBeVisible()
  expect(screen.queryByText('Send the invoice')).toBeNull()
  await user.keyboard('{Enter}')
  expect(
    screen.getByRole('heading', { name: 'Thursday, December 24, 2026' }),
  ).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Write one thing' })).toHaveFocus()
})

// Value: protects=a held arrow key does not fill the queue of the storage worker, where a kept line would wait;
// fails_when=each day on the way is read; no_claim=how long a read takes, see pnpm benchmark:offline.
test('an arrow key that is held down reads only the day it stops at', async () => {
  // Arrange
  const { host } = mountEditor({
    '2026-12-31': [finished(1, 'Send the invoice', '2026-12-31T04:00:00Z')],
    '2026-12-27': [finished(2, 'Stopped here', '2026-12-27T04:00:00Z')],
  })
  const user = await openYear()
  await screen.findByText('Send the invoice')
  act(() =>
    screen
      .getByRole('button', { name: 'December 31, 2026, 1 finished line' })
      .focus(),
  )
  let answer: () => void = () => undefined
  host.yearDay.mockImplementationOnce(
    async () =>
      new Promise((resolve) => {
        answer = (): void =>
          resolve({ total: 0, lines: [], isArchiveUnreadable: false })
      }),
  )
  host.yearDay.mockClear()

  // Act
  await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}')
  answer()

  // Assert
  expect(await screen.findByText('Stopped here')).toBeVisible()
  expect(host.yearDay.mock.calls.map(([, { day }]) => day)).toEqual([
    '2026-12-30',
    '2026-12-27',
  ])
})

test('the buttons beside the date lead to the day before, the day after and back to today', async () => {
  // Arrange
  mountEditor({
    '2026-12-31': [finished(1, 'Send the invoice', '2026-12-31T04:00:00Z')],
  })
  const user = await openYear()
  expect(await screen.findByRole('button', { name: 'Next day' })).toBeDisabled()

  // Act / Assert
  await user.click(screen.getByRole('button', { name: 'Previous day' }))
  expect(
    screen.getByRole('heading', { name: 'Wednesday, December 30, 2026' }),
  ).toBeVisible()
  expect(await screen.findByText('A rest day.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Previous day' }))
  await user.click(screen.getByRole('button', { name: 'Next day' }))
  expect(
    screen.getByRole('heading', { name: 'Wednesday, December 30, 2026' }),
  ).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Today' }))
  expect(
    screen.getByRole('heading', { name: 'Today, December 31, 2026' }),
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Today' })).toBeNull()
})

test('after midnight the new day is open when today was, and a day that was chosen stays', async () => {
  // Arrange
  const { host } = mountEditor({
    '2026-12-31': [finished(1, 'Send the invoice', '2026-12-31T04:00:00Z')],
  })
  const user = await openYear()
  await screen.findByText('Send the invoice')

  // Act
  await act(async () => {
    vi.setSystemTime(new Date('2026-12-31T15:00:05Z'))
    vi.advanceTimersByTime(10_000)
  })

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Today, January 1, 2027' }),
  ).toBeVisible()
  expect(host.year).toHaveBeenLastCalledWith(1, {
    lastDay: '2027-01-01',
    timezone: 'Asia/Tokyo',
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Previous day' }))
  await act(async () => {
    vi.setSystemTime(new Date('2027-01-01T15:00:05Z'))
    vi.advanceTimersByTime(10_000)
  })

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Thursday, December 31, 2026' }),
  ).toBeVisible()
})

test('after a flight the days are counted again in the new time zone', async () => {
  // Arrange
  const { host } = mountEditor({})
  await openYear()

  // Act
  await act(async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'America/Los_Angeles',
    } as Intl.ResolvedDateTimeFormatOptions)
    vi.advanceTimersByTime(10_000)
  })

  // Assert: 14:00 on December 31 in Tokyo is 21:00 on December 30 in Los Angeles.
  await waitFor(() =>
    expect(host.year).toHaveBeenLastCalledWith(1, {
      lastDay: '2026-12-30',
      timezone: 'America/Los_Angeles',
    }),
  )
})

// Value: protects=a line is never under a day it does not belong to; fails_when=the lines from before a flight stay
// under the date when the new ones cannot be read; no_claim=none beyond protects.
test('after a flight the lines from before are gone, also when the new ones cannot be read', async () => {
  // Arrange: 00:30 on December 31 in London is still December 30 in Los Angeles.
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    timeZone: 'Europe/London',
  } as Intl.ResolvedDateTimeFormatOptions)
  vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))
  const { host } = mountEditor({
    '2026-12-31': [finished(1, 'Send the invoice', '2026-12-31T00:30:00Z')],
  })
  await openYear()
  expect(await screen.findByText('Send the invoice')).toBeVisible()
  host.year.mockRejectedValue(new Error('storage-failed'))
  host.yearDay.mockRejectedValue(new Error('storage-failed'))

  // Act
  await act(async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'America/Los_Angeles',
    } as Intl.ResolvedDateTimeFormatOptions)
    vi.advanceTimersByTime(10_000)
  })

  // Assert
  expect(await screen.findByText(/^Could not read/)).toBeVisible()
  expect(screen.queryByText('Send the invoice')).toBeNull()
})

test('a window that cannot be seen reads nothing, and reads once when it is seen again', async () => {
  // Arrange
  const { host, publish } = mountEditor({
    '2026-12-31': [finished(1, 'Send the invoice', '2026-12-31T04:00:00Z')],
  })
  await openYear()
  await screen.findByText('Send the invoice')
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden')
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  host.year.mockClear()

  // Act / Assert
  await publish()
  await publish()
  expect(host.year).not.toHaveBeenCalled()
  visibility.mockReturnValue('visible')
  await act(
    async () => void document.dispatchEvent(new Event('visibilitychange')),
  )
  expect(host.year).toHaveBeenCalledTimes(1)
})

test('with an account the view says that it shows only this Mac and where the whole account is', async () => {
  // Arrange
  mountEditor({}, { sync: 'synced' })

  // Act
  await openYear()

  // Assert
  expect(
    screen.getByText(
      'No finished lines in the last 365 days, on this Mac only. CoreLive Dashboard shows your whole account.',
    ),
  ).toBeVisible()
})

test('older lines that cannot be read are named, and an empty day is not called a rest day then', async () => {
  // Arrange
  const { host } = mountEditor({})
  host.year.mockResolvedValue({ days: [], total: 0, isArchiveUnreadable: true })
  host.yearDay.mockResolvedValue({
    total: 0,
    lines: [],
    isArchiveUnreadable: true,
  })

  // Act
  await openYear()

  // Assert
  expect(
    await screen.findByText(
      'Some older lines could not be read, so they are missing here. Their file is still on this Mac.',
    ),
  ).toBeVisible()
  expect(
    await screen.findByText('No lines could be read for this day.'),
  ).toBeVisible()
  expect(
    screen.getByRole('button', {
      name: 'December 30, 2026, no lines could be read',
    }),
  ).toBeVisible()
})

test('a failed read shows no empty year, and "Try again" shows the lines', async () => {
  // Arrange
  const { host } = mountEditor({
    '2026-12-31': [finished(1, 'Send the invoice', '2026-12-31T04:00:00Z')],
  })
  host.year.mockRejectedValueOnce(new Error('Account changed'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(await screen.findByRole('button', { name: 'Your year' }))
  expect(
    await screen.findByText(
      'Could not read your finished lines. No file was changed.',
    ),
  ).toBeVisible()
  expect(screen.queryByRole('group', { name: /^Finished lines/ })).toBeNull()

  // Act
  await user.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  expect(await screen.findByText('Send the invoice')).toBeVisible()
  expect(screen.queryByText(/^Could not read/)).toBeNull()
})

test('a day with 250 lines shows 100 at first, and "Show more" brings the others', async () => {
  // Arrange
  mountEditor({
    '2026-12-31': Array.from({ length: 250 }, (_, n) =>
      finished(n, `Line ${n}`, '2026-12-31T04:00:00Z'),
    ),
  })
  const user = await openYear()
  expect(await screen.findAllByRole('listitem')).toHaveLength(100)

  // Act / Assert
  await user.click(screen.getByRole('button', { name: 'Show more' }))
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(200))
  await user.click(screen.getByRole('button', { name: 'Show more' }))
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(250))
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
})

test('a line whose text an older version did not keep still has its time, and says where the text is', async () => {
  // Arrange
  mountEditor({
    '2026-12-31': [finished(1, null, '2026-12-31T04:00:00Z', null)],
  })

  // Act
  await openYear()

  // Assert
  const line = await screen.findByRole('listitem')
  expect(within(line).getByText('13:00')).toBeVisible()
  expect(
    within(line).getByText('The text of this line is on CoreLive Dashboard.'),
  ).toBeVisible()
})

// Value: protects=writing is as fast as before after a look at the year; fails_when=the shortcut that shows
// LiveEditor lands in the year and the typed text goes nowhere; no_claim=that main sends the event, see OfflineEditorIPC.
test('LiveEditor that is asked for again with the year open comes back with the note and its caret', async () => {
  // Arrange
  const { reveal } = mountEditor({})
  const user = await openYear()

  // Act
  await reveal()
  await user.keyboard('!')

  // Assert
  const note = screen.getByRole('textbox', { name: 'Write one thing' })
  expect(note).toHaveFocus()
  expect(note).toHaveValue('Draft!')
  expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
})

test('the menu opens the year and closes it again, with the focus back in the note', async () => {
  // Arrange
  const { chooseYourYear } = mountEditor({})
  await screen.findByRole('textbox', { name: 'Write one thing' })

  // Act / Assert
  await chooseYourYear()
  expect(screen.getByRole('heading', { name: 'Your year' })).toHaveFocus()
  await chooseYourYear()
  expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Write one thing' })).toHaveFocus()
})

test('a menu choice from before the notes were open still opens the year', async () => {
  // Arrange / Act
  mountEditor({}, { opensEarly: true })

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Your year' }),
  ).toBeVisible()
})

test('Details and the year take turns over the note', async () => {
  // Arrange
  mountEditor({})
  const user = await openYear()

  // Act
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  expect(screen.getByRole('heading', { name: 'Details' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Your year' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
})

// Value: protects=the writer sees what Undo below the note did while the year is open, and Escape still works;
// fails_when=the result shows only in Details, or the focus is lost with the button; no_claim=the undo itself.
test('Undo below the year shows its result below the year and keeps the keyboard there', async () => {
  // Arrange
  const { host, workspace } = mountEditor({})
  host.command.mockImplementation(async (_generation, command) => {
    const base = workspace()
    const isUndo = command.type === 'undo'
    const completionId = 'completionId' in command ? command.completionId : ''
    const draft = { ...base.draft, revision: base.draft.revision + 1 }
    return {
      ok: true,
      generation: 1,
      revision: base.revision + 1,
      workspace: {
        ...base,
        revision: base.revision + 1,
        draft,
        recentUndo: isUndo
          ? []
          : [
              {
                ...finished(1, 'Draft', '2026-12-31T05:00:00Z'),
                id: completionId,
                title: 'Draft',
                categoryId: GENERAL,
                originalCategoryId: GENERAL,
                rawText: 'Draft',
                lineId: '00000000-0000-4000-8000-000000000001',
                lineIndex: 0,
                originalCompletedAt: Date.parse('2026-12-31T05:00:00Z'),
                timezone: 'Asia/Tokyo',
                revision: 1,
                undoUntil: Date.parse('2026-12-31T06:00:00Z'),
                cancelled: false,
                restored: false,
                remote: null,
                clearAfter: null,
                cleared: false,
              },
            ],
      },
      writtenDraft: { categoryId: GENERAL, draft },
    }
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(
    await screen.findByRole('textbox', { name: 'Write one thing' }),
  )
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  const undo = await screen.findByRole('button', {
    name: 'Undo the last finished line',
  })
  await user.click(screen.getByRole('button', { name: 'Your year' }))

  // Act
  await user.click(undo)

  // Assert
  expect(
    await screen.findByText('“Draft” is open again in General.'),
  ).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
})

// Value: protects=Escape and the place of the keyboard after each button of the view; fails_when=a button that goes
// away or turns off takes the focus with it; no_claim=when Chromium moves the focus, which QA checks.
test.each([
  {
    name: 'Today',
    press: async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'Previous day' }))
      await user.click(screen.getByRole('button', { name: 'Today' }))
    },
  },
  {
    name: 'Next day, up to today',
    press: async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'Previous day' }))
      await user.click(screen.getByRole('button', { name: 'Next day' }))
    },
  },
  {
    name: 'Show more, to the last line',
    press: async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'Show more' }))
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull(),
      )
    },
  },
])(
  'after "$name" the keyboard is still in the view and Escape closes it',
  async ({ press }) => {
    // Arrange
    mountEditor({
      '2026-12-31': Array.from({ length: 150 }, (_, n) =>
        finished(n, `Line ${n}`, '2026-12-31T04:00:00Z'),
      ),
    })
    const user = await openYear()
    await screen.findByRole('button', { name: 'Show more' })

    // Act
    await press(user)

    // Assert
    expect(
      screen.getByRole('heading', { name: 'Today, December 31, 2026' }),
    ).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
  },
)

test('at midnight the focus goes with the open day from the old cell to the new one', async () => {
  // Arrange
  mountEditor({})
  await openYear()
  const today = await screen.findByRole('button', {
    name: 'December 31, 2026, rest day',
  })
  act(() => today.focus())

  // Act
  await act(async () => {
    vi.setSystemTime(new Date('2026-12-31T15:00:05Z'))
    vi.advanceTimersByTime(10_000)
  })

  // Assert
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'January 1, 2027, rest day' }),
    ).toHaveFocus(),
  )
})

// Value: protects=text that someone types in a form; fails_when=⌘Y takes the form away with it; no_claim=none.
test('the menu leaves an open category form and its text alone', async () => {
  // Arrange
  const { chooseYourYear } = mountEditor({})
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(await screen.findByRole('combobox', { name: /category/i }))
  await user.click(await screen.findByRole('option', { name: /new category/i }))
  await user.type(await screen.findByRole('textbox', { name: /name/i }), 'Gard')

  // Act
  await chooseYourYear()

  // Assert
  expect(screen.getByRole('textbox', { name: /name/i })).toHaveValue('Gard')
  expect(screen.queryByRole('heading', { name: 'Your year' })).toBeNull()
})

test('showing LiveEditor for the year keeps a year that is open already', async () => {
  // Arrange
  const { chooseYourYear } = mountEditor({})
  await openYear()

  // Act
  await chooseYourYear(false)

  // Assert
  expect(screen.getByRole('heading', { name: 'Your year' })).toBeVisible()
})

test('from a note where ⌘ Enter finishes nothing, "Write a line" leads to a category where it does', async () => {
  // Arrange
  const { host } = mountEditor({}, { isNotesOnly: true })
  const user = await openYear()

  // Act
  await user.click(await screen.findByRole('button', { name: 'Write a line' }))

  // Assert
  expect(host.command).toHaveBeenCalledWith(
    1,
    expect.objectContaining({ type: 'select', categoryId: INVOICES }),
  )
})

// Value: protects=correcting an older line from the day it stands on; fails_when=only Details can take a line back, page by page; no_claim=the undo itself, which the storage worker covers.
test('a line of any day can be taken back from Your year', async () => {
  // Arrange
  const { host } = mountEditor({
    '2026-12-24': [finished(7, 'Wrapped the presents', '2026-12-24T03:00:00Z')],
  })
  const user = await openYear()
  await user.click(
    await screen.findByRole('button', {
      name: 'December 24, 2026, 1 finished line',
    }),
  )
  const line = (await screen.findByText('Wrapped the presents')).closest('li')

  // Act
  await user.click(within(line!).getByRole('button', { name: 'Undo' }))

  // Assert
  expect(host.command).toHaveBeenCalledWith(
    1,
    expect.objectContaining({
      type: 'undo',
      completionId: finished(7, '', '2026-12-24T03:00:00Z').id,
    }),
  )
})
