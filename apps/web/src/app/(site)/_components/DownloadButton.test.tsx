import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { DownloadButton } from './DownloadButton'

const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const DETAILS = 'Version 0.33.0, 126 MB. Apple silicon, macOS 13 or later.'

/** Makes the page believe that it is open on the given device. */
function visitWith(userAgent: string, touchPoints: number): void {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  Object.defineProperty(navigator, 'maxTouchPoints', {
    configurable: true,
    value: touchPoints,
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('one press starts the download on a Mac, and the next steps stand where it was pressed', async () => {
  // Arrange
  visitWith(MAC, 0)
  const user = userEvent.setup()
  render(<DownloadButton details={DETAILS} />)
  const link = screen.getByRole('link', { name: 'Download for Mac' })
  // The test page has no server that could answer with a file.
  link.addEventListener('click', (event) => event.preventDefault())

  // Act
  expect(screen.getByText(DETAILS)).toBeVisible()
  await user.click(link)

  // Assert
  expect(link).toHaveAttribute('href', '/download/mac')
  expect(screen.getByRole('status')).toHaveTextContent(
    'The download has started. Open the file, drag CoreLive to Applications, and open it there.',
  )
})

test.each([
  ['an iPhone', IPHONE, 5],
  ['an iPad, which calls itself a Macintosh', MAC, 5],
  ['a PC', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0],
])(
  'says that CoreLive needs a Mac before %s downloads a file it cannot open',
  async (_name, userAgent, touchPoints) => {
    // Arrange
    visitWith(userAgent, touchPoints)
    const user = userEvent.setup()
    render(<DownloadButton details={DETAILS} />)

    // Act
    await user.click(screen.getByRole('button', { name: 'Copy the link' }))

    // Assert
    expect(
      screen.getByText(
        'CoreLive runs on a Mac. Open this page there to download it.',
      ),
    ).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Download for Mac' })).toBeNull()
    await expect(navigator.clipboard.readText()).resolves.toBe(
      'https://www.corelive.app/download',
    )
    expect(screen.getByRole('button', { name: 'Link copied' })).toBeVisible()
  },
)
