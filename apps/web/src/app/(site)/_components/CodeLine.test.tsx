import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { CodeLine } from './CodeLine'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('the button copies the folder letter by letter and says so', async () => {
  // Arrange
  const user = userEvent.setup()
  render(
    <CodeLine label="Copy the folder">
      ~/Library/Application Support/CoreLive
    </CodeLine>,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Copy the folder' }))

  // Assert
  expect(await navigator.clipboard.readText()).toBe(
    '~/Library/Application Support/CoreLive',
  )
  expect(screen.getByText('Copied.')).toBeVisible()
  expect(screen.getByRole('code')).toHaveTextContent(
    '~/Library/Application Support/CoreLive',
  )
})

test('when the browser refuses, the visitor learns how to copy it by hand', async () => {
  // Arrange
  const user = userEvent.setup()
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
    new DOMException('denied', 'NotAllowedError'),
  )
  render(<CodeLine label="Copy the folder">~/Library</CodeLine>)

  // Act
  await user.click(screen.getByRole('button', { name: 'Copy the folder' }))

  // Assert
  expect(
    screen.getByText(
      'The browser did not allow it. Select the text and copy it.',
    ),
  ).toBeVisible()
})
