import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'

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

test('after a moment the button says "Copy" again, so that only one of two says "Copied"', async () => {
  // Arrange
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onTestFinished(() => void vi.useRealTimers())
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<CodeLine label="Copy the folder">~/Library</CodeLine>)
  const button = screen.getByRole('button', { name: 'Copy the folder' })

  // Act
  await user.click(button)

  // Assert
  expect(button).toHaveTextContent('Copied')

  // Act
  act(() => vi.advanceTimersByTime(3_000))

  // Assert
  expect(button).toHaveTextContent(/^Copy$/)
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

test('an entry of a settings file keeps its lines and the spaces before them', () => {
  // Act
  render(<CodeLine label="Copy the entry">{'{\n  "args": []\n}'}</CodeLine>)

  // Assert
  expect(screen.getByRole('code').textContent).toBe('{\n  "args": []\n}')
  // Every row and every part keeps its spaces, which HTML would draw as one.
  expect(
    screen
      .getByRole('code')
      .querySelectorAll('span:not(.whitespace-pre):not(.whitespace-pre-wrap)'),
  ).toHaveLength(0)
})

// Value: protects=a long path wraps in Safari too; fails_when=a row forbids line breaks, where WebKit ignores <wbr>; no_claim=how it looks, which `pnpm qa:widths` measures in both engines
test('a row may wrap and its parts may not, so a long path breaks after a slash in every browser', () => {
  // Act
  render(
    <CodeLine label="Copy the folder">
      ~/Library/Application Support/CoreLive
    </CodeLine>,
  )

  // Assert
  const [row] = screen.getByRole('code').children
  expect(row).toHaveClass('whitespace-pre-wrap')
  expect(
    [...row!.querySelectorAll('span')].map((part) => [
      part.textContent,
      part.className,
    ]),
  ).toEqual([
    ['~/Library/', 'whitespace-pre'],
    ['Application ', 'whitespace-pre'],
    ['Support/', 'whitespace-pre'],
    ['CoreLive', 'whitespace-pre'],
  ])
})

test('an empty line between two commands is shown as it is copied', () => {
  // Act
  render(<CodeLine label="Copy the commands">{'first\n\nsecond'}</CodeLine>)

  // Assert
  expect(screen.getByRole('code').textContent).toBe('first\n\nsecond')
})
