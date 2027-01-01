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
