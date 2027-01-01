import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { setWaitingPress } from '@/lib/waitingPress'

import { OfflineNotice } from './OfflineNotice'

const address = vi.hoisted(() => ({ pathname: '/help' }))
vi.mock('next/navigation', () => ({ usePathname: () => address.pathname }))
/** What Next.js has found out with a request of its own. */
const website = vi.hoisted(() => ({ isSilent: false }))
vi.mock('next/offline', () => ({ useOffline: () => website.isSilent }))

/** Plays a connection that goes or comes back. */
function setOnline(isOnline: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(isOnline)
  fireEvent(window, new Event(isOnline ? 'online' : 'offline'))
}

beforeEach(() => {
  address.pathname = '/help'
  website.isSilent = false
})
afterEach(() => vi.restoreAllMocks())

// Value: protects=somebody without a connection knows it; fails_when=the notice stays away, or stays when the connection is back; no_claim=what the browser calls offline.
test('the notice about a lost connection comes and goes with the connection', () => {
  // Arrange
  render(<OfflineNotice />)
  expect(screen.queryByText(/You are offline/)).toBeNull()

  // Act
  setOnline(false)

  // Assert
  expect(
    screen.getByText(
      'You are offline. Some pages open only when the connection is back.',
    ),
  ).toBeVisible()

  // Act
  setOnline(true)

  // Assert
  expect(screen.queryByText(/You are offline/)).toBeNull()
})

// Value: protects=a press without a connection does not look dead; fails_when=the notice does not name the pressed link, or keeps it after the page has opened; no_claim=that Next.js keeps the press, which QA covers.
test('a pressed link is named until its page opens', () => {
  // Arrange
  const show = () => (
    <>
      <a href="/exp" onClick={(event) => event.preventDefault()}>
        EXP+
      </a>
      <OfflineNotice />
    </>
  )
  const { rerender } = render(show())
  setOnline(false)

  // Act
  fireEvent.click(screen.getByRole('link', { name: 'EXP+' }))

  // Assert
  expect(
    screen.getByText('“EXP+” opens when the connection is back.'),
  ).toBeVisible()

  // Act
  setOnline(true)

  // Assert
  expect(
    screen.getByText('The connection is back. “EXP+” opens now.'),
  ).toBeVisible()

  // Act
  address.pathname = '/exp'
  act(() => rerender(show()))

  // Assert
  expect(screen.queryByText(/opens/)).toBeNull()
})

test.each([
  ['another website', 'https://github.com/laststance/corelive'],
  ['a place on the same page', '/help#questions'],
])('a link to %s waits for nothing', (_, href) => {
  // Arrange
  window.history.replaceState(null, '', '/help')
  render(
    <>
      <a href={href} onClick={(event) => event.preventDefault()}>
        A link
      </a>
      <OfflineNotice />
    </>,
  )
  setOnline(false)

  // Act
  fireEvent.click(screen.getByRole('link', { name: 'A link' }))

  // Assert
  expect(screen.queryByText(/opens when/)).toBeNull()
  window.history.replaceState(null, '', '/')
})

// Value: protects=the notice says what a pressed link waits for; fails_when=a silent website is blamed on a connection that is there; no_claim=how Next.js finds out.
test('a link that waits for a silent website does not blame the connection', () => {
  // Arrange
  const show = () => (
    <>
      <a href="/privacy" onClick={(event) => event.preventDefault()}>
        Privacy
      </a>
      <OfflineNotice />
    </>
  )
  website.isSilent = true
  const { rerender } = render(show())

  // Act
  fireEvent.click(screen.getByRole('link', { name: 'Privacy' }))

  // Assert
  expect(
    screen.getByText('“Privacy” opens when this website answers.'),
  ).toBeVisible()

  // Act
  website.isSilent = false
  rerender(show())

  // Assert
  expect(screen.getByText('“Privacy” opens now.')).toBeVisible()
  expect(screen.queryByText(/connection/)).toBeNull()
})

// Value: protects=whoever has changed their mind stays; fails_when=a pressed link cannot be given up, and its page opens while somebody is typing; no_claim=that Next.js lets go of its page when the address is written anew, which QA covers.
test('a link that waits for the connection can be given up', async () => {
  // Arrange
  render(
    <>
      <a href="/exp" onClick={(event) => event.preventDefault()}>
        EXP+
      </a>
      <OfflineNotice />
    </>,
  )
  setOnline(false)
  const link = screen.getByRole('link', { name: 'EXP+' })
  fireEvent.click(link)
  const writeAddress = vi.spyOn(window.history, 'replaceState')

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

  // Assert
  expect(screen.queryByText(/“EXP\+” opens/)).toBeNull()
  expect(screen.getByText(/^You are offline\./)).toBeVisible()
  expect(link).toHaveFocus()
  expect(writeAddress).toHaveBeenCalledTimes(1)
})

// Value: protects=the keyboard keeps its place; fails_when=the pressed link is gone with its dialog or menu, and after Cancel the keyboard starts at the top of the page; no_claim=what a screen reader says.
test('after Cancel the keyboard is at the page when the pressed link is gone', async () => {
  // Arrange
  render(
    <>
      <main id="content" tabIndex={-1}>
        <a href="/exp" onClick={(event) => event.preventDefault()}>
          EXP+
        </a>
      </main>
      <OfflineNotice />
    </>,
  )
  setOnline(false)
  const link = screen.getByRole('link', { name: 'EXP+' })
  fireEvent.click(link)
  link.remove()
  const cancel = screen.getByRole('button', { name: 'Cancel' })
  cancel.focus()

  // Act
  fireEvent.click(cancel)

  // Assert
  await vi.waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
})

// Value: protects=no promise is left without somebody who keeps it; fails_when=a page that is opening already can be given up, and the failed page below says for good that it opens in a moment; no_claim=how long it takes.
test('a page that is opening already has no Cancel', () => {
  // Arrange
  render(
    <>
      <a href="/exp" onClick={(event) => event.preventDefault()}>
        EXP+
      </a>
      <OfflineNotice />
    </>,
  )
  setOnline(false)
  fireEvent.click(screen.getByRole('link', { name: 'EXP+' }))
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()

  // Act
  setOnline(true)

  // Assert
  expect(
    screen.getByText('The connection is back. “EXP+” opens now.'),
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
})

// Value: protects=the keyboard goes where the last press was; fails_when=Cancel of a search result leads to a link that was given up before; no_claim=how a result is chosen.
test('Cancel does not lead back to a link that was given up before', async () => {
  // Arrange: a link is given up. Then the search makes another page wait, without a click on a link.
  render(
    <>
      <main id="content" tabIndex={-1}>
        <a href="/exp" onClick={(event) => event.preventDefault()}>
          EXP+
        </a>
      </main>
      <OfflineNotice />
    </>,
  )
  setOnline(false)
  fireEvent.click(screen.getByRole('link', { name: 'EXP+' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  act(() => setWaitingPress('“How do I undo a line?”'))
  const cancel = screen.getByRole('button', { name: 'Cancel' })
  cancel.focus()

  // Act
  fireEvent.click(cancel)

  // Assert
  await vi.waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
})
