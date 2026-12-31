import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'

import PrivacyPage from './page'

afterEach(cleanup)

test('a visitor learns what an account holds, who can read it and how to delete it', () => {
  // Arrange / Act
  render(<PrivacyPage />)

  // Assert
  expect(
    screen.getByRole('heading', { level: 1, name: 'Privacy' }),
  ).toBeVisible()
  expect(
    screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual([
    'On your Mac',
    'In your account',
    'On this website',
    'Who else has it',
    'Delete it',
    'Changes',
    'Ask us',
  ])
  expect(
    screen.getByText(
      'The text of your notes and files, your daily lines, and the settings of the app.',
    ),
  ).toBeVisible()
  // The copy comes before the button that nobody can undo.
  const answer = screen.getByText('How do I delete my account?').nextSibling
  expect(answer).toBeVisible()
  expect(answer?.textContent).toBe(
    'To keep a copy of your finished lines, press Download as text first, in the settings of CoreLive Dashboard. Then press Delete account there. Nobody can undo that. The notes and finished lines on your Macs stay. Some older lines say “The text of this line is on CoreLive Dashboard”. Their words are only in the account, and then they are gone. Every step',
  )
  expect(screen.getByRole('link', { name: 'Every step' })).toHaveAttribute(
    'href',
    '/help/delete-account',
  )
})

test('a visitor reaches each part of the page by its own address', () => {
  // Arrange / Act
  const { container } = render(<PrivacyPage />)

  // Assert
  const links = within(
    screen.getByRole('navigation', { name: 'On this page' }),
  ).getAllByRole('link')
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '#mac',
    '#account',
    '#website',
    '#others',
    '#delete',
    '#changes',
    '#ask',
  ])
  for (const link of links)
    expect(
      container.querySelector(link.getAttribute('href')!)?.textContent,
    ).toContain(link.textContent)
})

test('a visitor learns what the Chrome extension reads, and where the folder is', () => {
  // Arrange / Act
  const { container } = render(<PrivacyPage />)

  // Assert
  expect(
    screen.getByText(
      'Nothing, until you press its button. Then it reads the title and the address of the page that you look at, and Add to finished makes a finished line of both. A name and a password in front of the address, the part behind #, and a few codes that only say where you came from are left out. The rest stays as the site wrote it. Like every finished line, it goes to your account when you connect one.',
    ),
  ).toBeVisible()
  const folder = container.querySelector('#folder')
  expect(folder).toHaveTextContent('~/Library/Application Support/CoreLive')
  expect(
    screen.getByRole('link', { name: 'the folder of CoreLive' }),
  ).toHaveAttribute('href', '#folder')
})
