// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type { AppPlace } from '@corelive/desktop-contract/app-place'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import type { DurableEditorStore } from './editor/DurableEditorStore'
import { MoveToApplicationsLine } from './MoveToApplications'
import { ElectronSettingsPage } from './settings/ElectronSettingsPage'
import { renderWithSettings } from './settings/settingsTestkit'

afterEach(cleanup)

const FROM_THE_DMG: AppPlace = {
  needsMove: true,
  isMoving: false,
  message: 'CoreLive is not in your Applications folder yet.',
}

/** Shows the line below a note, with main and the workspace as the test wants them. */
async function mountLine({
  place = FROM_THE_DMG,
  finishedBefore = 0,
}: { place?: AppPlace; finishedBefore?: number } = {}) {
  const listeners = new Set<(place: AppPlace) => void>()
  let total = finishedBefore
  const api = {
    read: async () => place,
    move: vi.fn(async () => undefined),
    onChanged: (listener: (place: AppPlace) => void) => {
      listeners.add(listener)
      return (): void => {
        listeners.delete(listener)
      }
    },
  }
  const store = {
    host: { undoHistory: async () => ({ total, completions: [] }) },
  } as unknown as DurableEditorStore
  const view = (eligibleUndoCount: number) => (
    <>
      <textarea aria-label="Note" />
      <MoveToApplicationsLine
        api={api}
        store={store}
        main={
          {
            phase: 'ready',
            generation: 1,
            workspace: { eligibleUndoCount },
          } as Extract<OfflineEditorSnapshot, { phase: 'ready' }>
        }
      />
    </>
  )
  let rerender!: ReturnType<typeof render>['rerender']
  await act(async () => {
    rerender = render(view(0)).rerender
  })
  return {
    api,
    /** The workspace after a line was finished, or after its Undo. */
    setFinishedLines: async (count: number): Promise<void> => {
      total = count
      await act(async () => rerender(view(count)))
    },
    /** What main sends while it moves the app. */
    setPlace: async (next: AppPlace): Promise<void> =>
      act(async () => {
        for (const listener of listeners) listener(next)
      }),
  }
}

const moveButton = (): HTMLElement | null =>
  screen.queryByRole('button', { name: 'Move to Applications' })

// Value: protects=the first minute of a new person; fails_when=the offer stands there before the first finished line, or takes the caret when it comes; no_claim=the place on the screen, which the pictures show.
test('the offer comes after the first finished line and leaves the caret in the note', async () => {
  // Arrange
  const { setFinishedLines } = await mountLine()
  const note = screen.getByRole('textbox', { name: 'Note' })
  note.focus()

  // Assert
  expect(moveButton()).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toBeEmptyDOMElement()

  // Act
  await setFinishedLines(1)

  // Assert
  expect(moveButton()).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent(
    'CoreLive is not in your Applications folder yet.',
  )
  expect(note).toHaveFocus()

  // Act: the first line is not finished any more.
  await setFinishedLines(0)

  // Assert
  expect(moveButton()).not.toBeInTheDocument()
})

// Value: protects=a later start; fails_when=the offer waits for another finished line; no_claim=how old the lines are, which the workspace knows.
test('a later start offers the move from its beginning', async () => {
  // Arrange / Act
  await mountLine({ finishedBefore: 12 })

  // Assert
  expect(moveButton()).toBeVisible()
})

// Value: protects=the press and what follows it; fails_when=it asks main twice, loses the focus, or hides a failure; no_claim=the move itself, which applicationsFolder covers.
test('the button asks once, keeps the focus during the move, and works again after a failure', async () => {
  // Arrange
  const user = userEvent.setup()
  const { api, setPlace } = await mountLine({ finishedBefore: 1 })

  // Act
  await user.click(moveButton()!)
  await setPlace({
    needsMove: true,
    isMoving: true,
    message: 'Moving CoreLive to your Applications folder…',
  })
  await user.click(moveButton()!)

  // Assert
  expect(api.move).toHaveBeenCalledTimes(1)
  expect(moveButton()).toHaveFocus()
  expect(moveButton()).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('status')).toHaveTextContent(
    'Moving CoreLive to your Applications folder…',
  )

  // Act
  await setPlace({
    needsMove: true,
    isMoving: false,
    message:
      'CoreLive could not be moved. Drag it from the Finder to Applications.',
  })
  await user.click(moveButton()!)

  // Assert
  expect(screen.getByRole('status')).toHaveTextContent(
    'CoreLive could not be moved. Drag it from the Finder to Applications.',
  )
  expect(api.move).toHaveBeenCalledTimes(2)
})

// Value: protects=the answer after the move; fails_when=it is missing, has a button, or stays when main takes it back; no_claim=when main does that.
test('after the move, one sentence says that CoreLive arrived, without a button', async () => {
  // Arrange / Act
  const { setPlace } = await mountLine({
    place: {
      needsMove: false,
      isMoving: false,
      message: 'CoreLive is in your Applications folder now.',
    },
  })

  // Assert
  expect(screen.getByRole('status')).toHaveTextContent(
    'CoreLive is in your Applications folder now.',
  )
  expect(moveButton()).not.toBeInTheDocument()

  // Act
  await setPlace({ needsMove: false, isMoving: false, message: null })

  // Assert
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

// Value: protects=settings that would keep a path into the DMG; fails_when=Start at Login or the Chrome extension can be turned on from there, or nothing says why they are gone; no_claim=that main refuses them too.
test('Settings offers the move in place of the settings that need the Applications folder', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    place: FROM_THE_DMG,
  })

  // Act
  await user.click(moveButton()!)

  // Assert
  expect(fake.api.place.move).toHaveBeenCalledTimes(1)
  expect(
    screen.getByText('CoreLive is not in your Applications folder yet.'),
  ).toBeVisible()
  expect(
    screen.getByText(
      'Start at login, the Chrome extension, updates and AI agents need it there.',
    ),
  ).toBeVisible()
  expect(screen.queryByRole('switch', { name: 'Start at login' })).toBeNull()
  expect(screen.queryByRole('switch', { name: 'Chrome extension' })).toBeNull()
  expect(
    screen.queryByRole('button', { name: 'Show extension folder' }),
  ).toBeNull()
  expect(screen.getByRole('switch', { name: 'Hide app icon' })).toBeVisible()

  // Act
  act(() =>
    fake.setPlace({
      needsMove: true,
      isMoving: false,
      message:
        'CoreLive could not be moved. Drag it from the Finder to Applications.',
    }),
  )

  // Assert
  expect(
    screen.getByText(
      'CoreLive could not be moved. Drag it from the Finder to Applications.',
    ),
  ).toBeVisible()
})

// Value: protects=turning a setting off that points to a place that goes away; fails_when=outside Applications a switch that is on is hidden, or one can be turned on; no_claim=that main turns it off, which its own tests cover.
test('outside Applications, a setting that is on can be turned off but not on again', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    place: FROM_THE_DMG,
    openAtLogin: true,
  })
  const toggle = await screen.findByRole('switch', { name: 'Start at login' })
  expect(toggle).toBeChecked()
  expect(screen.queryByRole('switch', { name: 'Chrome extension' })).toBeNull()

  // Act
  await user.click(toggle)

  // Assert
  await waitFor(() => expect(toggle).not.toBeChecked())
  expect(fake.api.settings.setStartAtLogin).toHaveBeenCalledExactlyOnceWith(
    false,
  )
  expect(toggle).toBeDisabled()
})
