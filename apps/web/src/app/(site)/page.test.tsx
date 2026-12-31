import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import StartPage from './page'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Opens the start page on a Mac while GitHub does not answer. */
async function visitStartPage(): Promise<void> {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 503 })),
  )
  render(await StartPage())
}

test('the start page says what CoreLive is and offers the download without an account', async () => {
  // Arrange / Act
  await visitStartPage()

  // Assert
  expect(
    screen.getByRole('heading', { level: 1, name: 'What you finish stays.' }),
  ).toBeVisible()
  expect(
    screen.getByText(
      'CoreLive is a done notepad for Mac: write a line, press ⌘ Enter, and it stays with its day. It is free, and you need no account.',
    ),
  ).toBeVisible()
  const downloads = screen.getAllByRole('link', { name: 'Download for Mac' })
  expect(downloads.map((link) => link.getAttribute('href'))).toEqual([
    '/download/mac',
    '/download/mac',
  ])
})

test('search engines get the same questions and answers as the visitor', async () => {
  // Arrange / Act
  await visitStartPage()

  // Assert
  const data: unknown = JSON.parse(
    document.querySelector('script[type="application/ld+json"]')?.textContent ??
      '',
  )
  expect(data).toMatchObject({
    '@type': 'FAQPage',
    mainEntity: expect.arrayContaining([
      {
        '@type': 'Question',
        name: 'What does it cost?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Nothing. CoreLive for Mac and CoreLive Dashboard are free.',
        },
      },
    ]),
  })
  expect(screen.getByText('What does it cost?')).toBeVisible()
  expect(
    screen.getByText(
      'Nothing. CoreLive for Mac and CoreLive Dashboard are free.',
    ),
  ).toBeVisible()
})

test('the evening list of the made-up day holds every line that the day finished', async () => {
  // Arrange / Act
  await visitStartPage()

  // Assert
  const evening = screen
    .getByRole('heading', { name: 'In the evening, the day is there' })
    .closest('li')
  expect(evening).toHaveTextContent(
    /9:05 AM.*Water the plants.*9:20 AM.*Reply to the landlord.*9:40 AM.*Pay the rent.*11:20 AM.*How houseplants drink.*2:10 PM.*Fix the login test/,
  )
})
