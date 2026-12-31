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
      'CoreLive is the done notepad for Mac: press ⌘ Enter, and the line stays in your note and in your year, without an account. It is free.',
    ),
  ).toBeVisible()
  const downloads = screen.getAllByRole('link', { name: 'Download for Mac' })
  expect(downloads.map((link) => link.getAttribute('href'))).toEqual([
    '/download/mac?file=dmg',
    '/download/mac?file=dmg',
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
    /9:05 AM.*Send the invoice.*9:20 AM.*Pay the rent.*9:40 AM.*Fix the lamp.*11:20 AM.*How houseplants drink.*2:10 PM.*Repair the broken links/,
  )
})
