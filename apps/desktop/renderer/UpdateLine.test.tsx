// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type { AppPlace } from '@corelive/desktop-contract/app-place'
import type { AppUpdate } from '@corelive/desktop-contract/app-update'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { UpdateLine } from './UpdateLine'

// Testing Library waits for a real moment after each key.
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const AVAILABLE: AppUpdate = {
  version: '0.38.0',
  step: 'available',
  message: 'CoreLive 0.38.0 is available',
  installsAtQuit: true,
}
const DOWNLOADING: AppUpdate = {
  version: '0.38.0',
  step: 'downloading',
  message: 'Downloading CoreLive 0.38.0…',
  installsAtQuit: true,
}
const READY: AppUpdate = {
  version: '0.38.0',
  step: 'ready',
  message: 'CoreLive 0.38.0 is ready',
  installsAtQuit: true,
}

/** Shows the line beside a note, with main as the test wants it. The caret is in the note. */
async function mountLine({
  update = null,
  placeMessage = null,
}: { update?: AppUpdate | null; placeMessage?: string | null } = {}) {
  const listeners = new Set<(update: AppUpdate | null) => void>()
  const send = async (next: AppUpdate | null): Promise<void> =>
    act(async () => {
      for (const listener of listeners) listener(next)
    })
  const api = {
    place: {
      read: async (): Promise<AppPlace> => ({
        needsMove: false,
        isMoving: false,
        message: placeMessage,
      }),
      move: async () => undefined,
      onChanged: () => () => undefined,
    },
    update: {
      read: async () => update,
      download: vi.fn(async () => true),
      restart: vi.fn(async () => true),
      dismiss: vi.fn(async () => undefined),
      onChanged: (listener: (update: AppUpdate | null) => void) => {
        listeners.add(listener)
        return (): void => {
          listeners.delete(listener)
        }
      },
    },
  }
  function Note({ isUnsaved }: { isUnsaved: boolean }) {
    const note = useRef<HTMLTextAreaElement>(null)
    return (
      <>
        <textarea ref={note} aria-label="Note" />
        <UpdateLine
          api={api}
          note={note}
          hasStatusLine
          isUnsaved={isUnsaved}
          onGoOn={() => note.current?.focus()}
        />
      </>
    )
  }
  let rerender!: ReturnType<typeof render>['rerender']
  await act(async () => {
    rerender = render(<Note isUnsaved={false} />).rerender
  })
  const user = userEvent.setup({ delay: null })
  await act(async () => note().focus())
  return {
    api: api.update,
    user,
    send,
    setUnsaved: async (isUnsaved: boolean): Promise<void> =>
      act(async () => rerender(<Note isUnsaved={isUnsaved} />)),
  }
}

const note = (): HTMLTextAreaElement => screen.getByLabelText('Note')
const rest = async (ms: number): Promise<void> =>
  act(async () => {
    vi.advanceTimersByTime(ms)
  })
const button = (name: string): HTMLElement =>
  screen.getByRole('button', { name })

// Value: protects=Issue 336, every letter of somebody who writes while an update is found and while its download ends; fails_when=the line takes the focus or a key reaches one of its buttons; no_claim=the keys of macOS, which the hidden app and the virtual machine show.
test('all letters stay in the note while an update is found, downloaded and ready', async () => {
  // Arrange
  const { api, user, send } = await mountLine()

  // Act
  await user.keyboard('Buy milk{Enter}')
  await send(AVAILABLE)
  await rest(5000)
  expect(screen.getByText('CoreLive 0.38.0 is available')).toBeVisible()
  await user.keyboard('and two breads{Enter}')
  await send(DOWNLOADING)
  await user.keyboard('Call Ada ')
  await send(READY)
  await user.keyboard('today{Enter}')

  // Assert
  expect(note()).toHaveValue('Buy milk\nand two breads\nCall Ada today\n')
  expect(note()).toHaveFocus()
  expect(api.download).not.toHaveBeenCalled()
  expect(api.restart).not.toHaveBeenCalled()
  expect(api.dismiss).not.toHaveBeenCalled()
})

// Value: protects=a note that keeps its place while somebody uses it; fails_when=the line comes between two words, in the middle of a Japanese word, or under a pointer on its way to a button.
test.each([
  ['a key', () => fireEvent.keyDown(note(), { key: 'a' })],
  ['a dictated word', () => fireEvent.input(note())],
  ['the pointer', () => fireEvent.pointerMove(window)],
  ['a scroll', () => fireEvent.scroll(note())],
])('%s holds the line back for another 5 seconds', async (_name, act) => {
  // Arrange
  await mountLine({ update: AVAILABLE })
  await rest(4900)

  // Act
  act()
  await rest(4900)

  // Assert
  expect(screen.queryByText('CoreLive 0.38.0 is available')).toBeNull()
  await rest(100)
  expect(screen.getByText('CoreLive 0.38.0 is available')).toBeVisible()
})

test('the line waits for the end of a Japanese word, also when its writer thinks for a minute', async () => {
  // Arrange
  const { send } = await mountLine()
  fireEvent.compositionStart(note())
  await send(AVAILABLE)

  // Act
  await rest(60_000)

  // Assert
  expect(screen.queryByText('CoreLive 0.38.0 is available')).toBeNull()
  fireEvent.compositionEnd(note())
  await rest(5000)
  expect(screen.getByText('CoreLive 0.38.0 is available')).toBeVisible()
})

test('a press on Download downloads once and leaves the caret in the note', async () => {
  // Arrange
  const { api, user, send } = await mountLine({ update: AVAILABLE })
  await rest(5000)
  note().setSelectionRange(0, 0)

  // Act
  await user.click(button('Download'))
  await send(DOWNLOADING)
  await user.click(button('Download'))
  await user.keyboard('x')

  // Assert
  expect(api.download).toHaveBeenCalledTimes(1)
  expect(button('Download')).toHaveAttribute('aria-disabled', 'true')
  expect(note()).toHaveFocus()
  expect(note()).toHaveValue('x')
})

// Value: protects=the word under the ×; fails_when=the line is gone before the second half of a double-click, which then selects a word of the note, and the next letter replaces it.
test('the place of the line stays for a moment after ×, and for as long as somebody types', async () => {
  // Arrange
  const { api, user, send } = await mountLine({ update: AVAILABLE })
  await rest(5000)
  const line = screen.getByRole('group', { name: 'Update' })

  // Act
  await user.click(button('Dismiss update message'))
  await send(null)

  // Assert
  expect(api.dismiss).toHaveBeenCalledExactlyOnceWith(
    'CoreLive 0.38.0 is available',
  )
  expect(line).toHaveClass('*:invisible', 'min-h-10')
  await user.keyboard('on and on')
  await rest(900)
  expect(line).toHaveClass('min-h-10')
  await rest(100)
  expect(line).not.toHaveClass('min-h-10')
})

test('a press on × that began before the next sentence does not put that one away', async () => {
  // Arrange
  const { api, send } = await mountLine({ update: DOWNLOADING })
  await rest(5000)

  // Act
  fireEvent.pointerDown(button('Dismiss update message'))
  await send(READY)
  fireEvent.click(button('Dismiss update message'), { detail: 1 })

  // Assert
  expect(api.dismiss).not.toHaveBeenCalled()
})

// Value: protects=a restart that nobody asked for; fails_when=the package is there at once and the second half of a double-click on Download lands on Restart.
test('the second half of a double-click on Download does not restart CoreLive', async () => {
  // Arrange
  const { api, send } = await mountLine({ update: AVAILABLE })
  await rest(5000)

  // Act
  fireEvent.pointerDown(button('Download'))
  fireEvent.click(button('Download'), { detail: 1 })
  await send(READY)
  fireEvent.pointerDown(button('Restart'))
  fireEvent.click(button('Restart'), { detail: 2 })

  // Assert
  expect(api.download).toHaveBeenCalledTimes(1)
  expect(api.restart).not.toHaveBeenCalled()
})

// Value: protects=a restart that nobody asked for; fails_when=the update gets ready between the press and the release of the pointer, and the press on Download counts for Restart.
test('a press that began on Download does not restart CoreLive', async () => {
  // Arrange
  const { api, send } = await mountLine({ update: DOWNLOADING })
  await rest(5000)

  // Act
  fireEvent.pointerDown(button('Download'))
  await send(READY)
  fireEvent.click(button('Restart'), { detail: 1 })

  // Assert
  expect(api.restart).not.toHaveBeenCalled()

  // Act
  fireEvent.pointerDown(button('Restart'))
  fireEvent.click(button('Restart'), { detail: 1 })

  // Assert
  expect(api.restart).toHaveBeenCalledTimes(1)
})

// Value: protects=a note where Tab was meant as an indent, or Tab and Return as "Finish the line" when that button is not there; fails_when=the next key after Tab downloads, restarts or dismisses, or the next letters are lost.
test.each(['{Enter}', ' ', 'word and more'])(
  'Tab and then "%s" in the note press no button of the line',
  async (keys) => {
    // Arrange
    const { api, user } = await mountLine({ update: READY })
    await rest(5000)

    // Act
    await user.tab()
    await user.keyboard(keys)

    // Assert
    expect(api.restart).not.toHaveBeenCalled()
    expect(api.dismiss).not.toHaveBeenCalled()
    expect(note()).toHaveValue(keys === 'word and more' ? keys : '')
  },
)

// Value: protects=somebody who pressed Download with the keyboard and waits; fails_when=the button under the focus turns into Restart, so the next Return restarts CoreLive.
test('the focus goes back to the note before Download turns into Restart', async () => {
  // Arrange
  const { api, user, send } = await mountLine({ update: AVAILABLE })
  await rest(5000)
  await user.tab()
  await user.tab()
  expect(button('Download')).toHaveFocus()
  await user.keyboard('{Enter}')
  await send(DOWNLOADING)
  expect(button('Download')).toHaveFocus()

  // Act
  await send(READY)
  await user.keyboard('{Enter} ')

  // Assert: the focus waits beside the button, so another Tab reaches Restart.
  expect(api.download).toHaveBeenCalledTimes(1)
  expect(api.restart).not.toHaveBeenCalled()
  expect(note()).toHaveValue('')
  await user.tab()
  expect(button('Restart')).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(api.restart).toHaveBeenCalledTimes(1)
})

// Value: protects=what is selected in the note, and a connection that is gone; fails_when=a held Return presses Download again after each failure, or replaces the selection once the focus is back in the note.
test('a held key presses once, and does nothing in the note afterwards', async () => {
  // Arrange
  const { api, send } = await mountLine({ update: AVAILABLE })
  await rest(5000)
  button('Download').focus()

  // Act
  fireEvent.keyDown(button('Download'), { key: 'Enter', code: 'Enter' })
  fireEvent.click(button('Download'), { detail: 0 })
  await send(DOWNLOADING)
  await send({ ...AVAILABLE, message: 'CoreLive 0.38.0 was not downloaded' })
  const isRepeated = fireEvent.keyDown(button('Download'), {
    key: 'Enter',
    code: 'Enter',
    repeat: true,
  })

  // Assert: the browser presses the button only when nobody prevents it.
  expect(isRepeated).toBe(false)
  expect(api.download).toHaveBeenCalledExactlyOnceWith('0.38.0')

  // Act: the server takes the version back, and the focus goes to the note.
  await send(null)

  // Assert
  expect(note()).toHaveFocus()
  const repeatInNote = (): boolean =>
    fireEvent.keyDown(note(), { key: 'Enter', code: 'Enter', repeat: true })
  expect(repeatInNote()).toBe(false)
  fireEvent.keyUp(note(), { key: 'Shift', code: 'ShiftLeft' })
  expect(repeatInNote()).toBe(false)
  fireEvent.keyUp(note(), { key: 'Enter', code: 'Enter' })
  expect(repeatInNote()).toBe(true)
})

// Value: protects=what is selected in the note when the disk refuses it; fails_when=a Return that is still held on Restart reaches the note once the restart was refused.
test('a held Return on a refused Restart does not reach the note', async () => {
  // Arrange
  const { api } = await mountLine({ update: READY })
  api.restart.mockResolvedValueOnce(false)
  await rest(5000)
  button('Restart').focus()

  // Act
  fireEvent.keyDown(button('Restart'), { key: 'Enter', code: 'Enter' })
  await act(async () => {
    fireEvent.click(button('Restart'), { detail: 0 })
  })

  // Assert
  expect(note()).toHaveFocus()
  expect(
    fireEvent.keyDown(note(), { key: 'Enter', code: 'Enter', repeat: true }),
  ).toBe(false)
  fireEvent.keyUp(note(), { key: 'Enter', code: 'Enter' })
})

test('Restart asks main once, and a refused restart leads back to the note', async () => {
  // Arrange
  const { api, user } = await mountLine({ update: READY })
  api.restart.mockResolvedValueOnce(false)
  await rest(5000)

  // Act
  await user.click(button('Restart'))

  // Assert
  expect(api.restart).toHaveBeenCalledTimes(1)
  expect(note()).toHaveFocus()
})

// Value: protects=the message about writing that is not saved; fails_when=the update stands beside it, or Restart can be pressed or reached with Tab meanwhile.
test('writing that is not saved puts the update away until it is saved', async () => {
  // Arrange
  const { user, setUnsaved } = await mountLine({ update: READY })
  await rest(5000)
  await user.tab()
  await user.tab()
  expect(button('Restart')).toHaveFocus()

  // Act
  await setUnsaved(true)

  // Assert
  expect(
    screen.getByText('CoreLive 0.38.0 is ready').parentElement,
  ).toHaveClass('*:invisible')
  expect(note()).toHaveFocus()

  // Act
  await setUnsaved(false)

  // Assert
  expect(
    screen.getByText('CoreLive 0.38.0 is ready').parentElement,
  ).not.toHaveClass('*:invisible')
})

test('after a refused restart the focus is where it was before the press', async () => {
  // Arrange
  const { api, user } = await mountLine({ update: READY })
  api.restart.mockResolvedValueOnce(false)
  await rest(5000)
  const search = document.createElement('input')
  document.body.append(search)
  onTestFinished(() => search.remove())
  search.focus()

  // Act
  await user.click(button('Restart'))

  // Assert
  expect(search).toHaveFocus()
})

test('the × puts the line away with the keyboard too, and the next step brings it back', async () => {
  // Arrange
  const { api, user, send } = await mountLine({ update: AVAILABLE })
  await rest(5000)
  await user.tab()
  await user.tab()
  await user.tab()
  expect(button('Dismiss update message')).toHaveFocus()

  // Act
  await user.keyboard('{Enter}')
  await send(null)

  // Assert
  expect(api.dismiss).toHaveBeenCalledTimes(1)
  expect(note()).toHaveFocus()
  expect(screen.queryByText('CoreLive 0.38.0 is available')).toBeNull()

  // Act
  await send(READY)
  await rest(5000)

  // Assert
  expect(screen.getByText('CoreLive 0.38.0 is ready')).toBeVisible()
})

test('the update waits while CoreLive says something about the Applications folder', async () => {
  // Arrange
  await mountLine({
    update: AVAILABLE,
    placeMessage: 'CoreLive is in your Applications folder now.',
  })

  // Act
  await rest(60_000)

  // Assert
  expect(screen.queryByText('CoreLive 0.38.0 is available')).toBeNull()
})

// Value: protects=VoiceOver reading each sentence once; fails_when=the live region comes together with its words, which stays silent, or is mounted again at the next step.
test('a screen reader hears the sentence arrive in one region that stays', async () => {
  // Arrange
  const { send } = await mountLine({ update: AVAILABLE })
  const region = screen.getByRole('status')
  expect(region).toBeEmptyDOMElement()

  // Act
  await rest(5000)
  await send(READY)

  // Assert
  expect(screen.getByRole('status')).toBe(region)
  expect(region).toHaveTextContent(/^CoreLive 0\.38\.0 is ready$/)
})
