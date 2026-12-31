import { cleanup, render, screen } from '@testing-library/react'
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
  ])
  expect(
    screen.getByText(
      'The text of your notes and files, your daily lines, and the settings of the app.',
    ),
  ).toBeVisible()
  expect(
    screen.getByText(
      /In CoreLive Dashboard, open Settings and press Delete account\./,
    ),
  ).toBeVisible()
})
