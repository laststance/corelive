import { ORPCError } from '@orpc/client'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { CopyLinesButton } from './CopyLinesButton'

const LINE = {
  id: 1,
  source: 'completed',
  title: 'Water the plants',
  completedAt: new Date(2026, 11, 31, 15, 50),
  category: { id: 4, name: 'Home', color: 'green', parentId: null },
} as never

test('a day can be pasted as text, with times and categories', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<CopyLinesButton tasks={[LINE]} />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Copy as text' }))

  // Assert
  expect(await screen.findByText('1 finished line copied.')).toBeVisible()
  expect(await navigator.clipboard.readText()).toMatch(
    /^Thursday, December 31, 2026\n {2}(?:3:50 PM|15:50) {2}Water the plants {2}\(Home\)\n$/,
  )
})

test('a browser that refuses the clipboard is no silent button', async () => {
  // Arrange
  const user = userEvent.setup()
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
    new Error('NotAllowedError'),
  )
  render(<CopyLinesButton tasks={[LINE]} />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Copy as text' }))

  // Assert
  expect(
    await screen.findByText(
      'The browser did not allow it. Select the lines and copy them.',
    ),
  ).toBeVisible()
})

// Value: protects=the person repairs what is broken; fails_when=a lost connection, a failed server and a refused clipboard read the same; no_claim=what each browser says about them.
test.each([
  [
    'a lost connection',
    new TypeError('Failed to fetch'),
    'CoreLive could not reach the server. Check your connection. Nothing was copied.',
  ],
  [
    'a server that failed',
    new ORPCError('INTERNAL_SERVER_ERROR'),
    'That did not work. Nothing was copied. Try again.',
  ],
])(
  'lines that could not be read because of %s are not copied, and the button says why',
  async (_cause, failure, sentence) => {
    // Arrange: like a browser, the clipboard fails with the text that it waits for.
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'write').mockImplementation(
      async ([item]) => {
        await item?.getType('text/plain')
      },
    )
    render(
      <CopyLinesButton
        tasks={async () => {
          throw failure
        }}
      />,
    )

    // Act
    await user.click(screen.getByRole('button', { name: 'Copy as text' }))

    // Assert
    expect(await screen.findByText(sentence)).toBeVisible()
  },
)

test('a refused clipboard is not taken for a lost connection when the lines had to be read first', async () => {
  // Arrange
  const user = userEvent.setup()
  vi.spyOn(navigator.clipboard, 'write').mockRejectedValue(
    new DOMException('Write permission denied.', 'NotAllowedError'),
  )
  render(<CopyLinesButton tasks={async () => [LINE]} />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Copy as text' }))

  // Assert
  expect(await screen.findByRole('status')).toHaveTextContent(
    'The browser did not allow it. Download as text in Settings has all your lines.',
  )
  // Most of them are not on the page, so nobody can select them.
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'href',
    '/settings',
  )
})
