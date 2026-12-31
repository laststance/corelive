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
    'To keep a copy of your finished lines, press Download as text first, in the settings of CoreLive Dashboard. Then press Delete account there. Nobody can undo that. The notes and finished lines on your Macs stay. Only the words of a line that says “The text of this line is on CoreLive Dashboard” are gone. Every step',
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
    '#ask',
  ])
  for (const link of links)
    expect(
      container.querySelector(link.getAttribute('href')!)?.textContent,
    ).toContain(link.textContent)
})
