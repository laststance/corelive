import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, test, vi } from 'vitest'

import { DownloadButton } from './DownloadButton'

const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const DETAILS = 'Needs a Mac with an M1 chip or later and macOS 13 or later.'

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
  vi.unstubAllGlobals()
})

test('one press asks for the file on a Mac, and the next step stands where it was pressed', async () => {
  // Arrange
  visitWith(MAC, 0)
  const user = userEvent.setup()
  render(<DownloadButton details={DETAILS} />)
  const link = screen.getByRole('link', { name: 'Download for Mac' })
  // The test page has no server that could answer with a file.
  link.addEventListener('click', (event) => event.preventDefault())

  // Act
  await user.click(link)

  // Assert
  expect(link).toHaveAttribute('href', '/download/mac')
  expect(screen.getByText(DETAILS)).toBeVisible()
  expect(
    screen.getByText(/When the download is finished, open the file/),
  ).toBeVisible()
  expect(
    screen.getByRole('link', { name: 'Choose the file yourself' }),
  ).toHaveAttribute('href', 'https://github.com/laststance/corelive/releases')
})

test.each([
  ['an iPhone', IPHONE, 5],
  ['an iPad, which calls itself a Macintosh', MAC, 5],
  ['a PC', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0],
])(
  'offers %s the address for the Mac instead of a file it cannot open',
  async (_name, userAgent, touchPoints) => {
    // Arrange
    visitWith(userAgent, touchPoints)
    const user = userEvent.setup()
    render(<DownloadButton details={DETAILS} />)

    // Act
    await user.click(screen.getByRole('button', { name: 'Copy the link' }))

    // Assert
    expect(
      screen.getByText('CoreLive runs on a Mac. Open this address there:'),
    ).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Download for Mac' })).toBeNull()
    await expect(navigator.clipboard.readText()).resolves.toBe(
      'https://corelive.app/download',
    )
    expect(screen.getByText('Copied. Paste it on your Mac.')).toBeVisible()
  },
)

test('opens the share sheet on a phone that has one, so the address reaches the Mac', async () => {
  // Arrange
  visitWith(IPHONE, 5)
  const user = userEvent.setup()
  const share = vi.fn(async () => {})
  vi.stubGlobal('navigator', Object.assign(navigator, { share }))
  render(<DownloadButton details={DETAILS} />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Share the link' }))

  // Assert
  expect(share).toHaveBeenCalledWith({
    title: 'CoreLive for Mac',
    url: 'https://corelive.app/download',
  })
  Reflect.deleteProperty(navigator, 'share')
})

test.each([
  ['closes the sheet', 'AbortError', ''],
  [
    'has a browser that refuses to share',
    'NotAllowedError',
    'The browser did not allow it. Select the address above and copy it.',
  ],
])(
  'a visitor who %s gets the right message',
  async (_name, errorName, message) => {
    // Arrange
    visitWith(IPHONE, 5)
    const user = userEvent.setup()
    const share = vi.fn(async () => {
      throw new DOMException('Share failed', errorName)
    })
    vi.stubGlobal('navigator', Object.assign(navigator, { share }))
    render(<DownloadButton details={DETAILS} />)

    // Act
    await user.click(screen.getByRole('button', { name: 'Share the link' }))

    // Assert
    expect(screen.getByRole('status')).toHaveTextContent(message)
    Reflect.deleteProperty(navigator, 'share')
  },
)

test('a phone without scripts gets the address and no button that does nothing', () => {
  // Arrange / Act
  const html = renderToString(<DownloadButton details={DETAILS} />)

  // Assert
  expect(html).toContain('value="corelive.app/download"')
  expect(html).not.toContain('Copy the link')
  expect(html).toContain('Download for Mac')
})

test('says how to copy the address by hand when the browser refuses', async () => {
  // Arrange
  visitWith(IPHONE, 5)
  const user = userEvent.setup()
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
    new DOMException('Write permission denied.', 'NotAllowedError'),
  )
  render(<DownloadButton details={DETAILS} />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Copy the link' }))

  // Assert
  expect(
    screen.getByText(
      'The browser did not allow it. Select the address above and copy it.',
    ),
  ).toBeVisible()
  expect(
    screen.getByRole('textbox', { name: 'Address of the download page' }),
  ).toHaveValue('corelive.app/download')
})
