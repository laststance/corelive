import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { WriteLineButton } from './WriteLineButton'

const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36'
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'

/** Opens the page on a device.
 * @example openOn(MAC) */
function openOn(userAgent: string): void {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  render(<WriteLineButton />)
}

/** Collects what the browser would open, and opens nothing. */
const opened: string[] = []
const collect = (event: MouseEvent): void => {
  const link = event.target instanceof Element && event.target.closest('a')
  if (!link || event.defaultPrevented) return
  event.preventDefault()
  opened.push(link.href)
}
beforeEach(() => document.addEventListener('click', collect))
afterEach(() => {
  document.removeEventListener('click', collect)
  opened.length = 0
  vi.restoreAllMocks()
})

// Value: protects=the way from the Dashboard to the next line is one press; fails_when=the press opens nothing, or stays silent when CoreLive is not there; no_claim=what the Mac app does with the address (deep-link-manager.test.mjs).
test('"Write a line in CoreLive" opens LiveEditor on a Mac and says what comes next', async () => {
  // Arrange
  openOn(MAC)

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Write a line in CoreLive' }),
  )

  // Assert
  expect(opened).toEqual(['corelive://create'])
  const next = screen.getByRole('dialog', { name: 'Write a line in CoreLive' })
  expect(next).toHaveTextContent(
    'CoreLive opens on this MacWrite what you did and press ⌘ Enter. The line shows up here when this Mac is connected: Settings ▸ Account in CoreLive.',
  )
  expect(next).toHaveTextContent('Nothing opened? Get CoreLive for Mac')
  expect(next).toHaveFocus()
})

test('on a phone "Write a line in CoreLive" opens nothing and says where lines are written', async () => {
  // Arrange
  openOn(PHONE)

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Write a line in CoreLive' }),
  )

  // Assert
  expect(opened).toEqual([])
  expect(
    screen.getByRole('dialog', { name: 'Write a line in CoreLive' }),
  ).toHaveTextContent('Lines are written on a Mac')
})

test('without a connected Mac it says how a line gets here', async () => {
  // Arrange: the page cannot know whether this Mac is connected, so it tells everybody.
  openOn(MAC)

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Write a line in CoreLive' }),
  )

  // Assert
  expect(
    screen.getByRole('dialog', { name: 'Write a line in CoreLive' }),
  ).toHaveTextContent(
    'The line shows up here when this Mac is connected: Settings ▸ Account in CoreLive.',
  )
})

test('the space bar presses the button too', async () => {
  // Arrange
  openOn(MAC)
  screen.getByRole('button', { name: 'Write a line in CoreLive' }).focus()

  // Act
  await userEvent.keyboard(' ')

  // Assert
  expect(opened).toEqual(['corelive://create'])
})

test('a screen reader hears the words of the hint and not only its name', async () => {
  // Arrange
  openOn(PHONE)

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Write a line in CoreLive' }),
  )

  // Assert
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
    /Lines are written on a Mac.*Open CoreLive there, write what you did and press ⌘ Enter.*The line shows up here when that Mac is connected/,
  )
})

test('Escape closes the hint and the button has the focus again', async () => {
  // Arrange
  openOn(PHONE)
  const button = screen.getByRole('button', {
    name: 'Write a line in CoreLive',
  })
  await userEvent.click(button)

  // Act
  await userEvent.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(button).toHaveFocus()
})
