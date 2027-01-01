import { ClerkAPIResponseError } from '@clerk/nextjs/errors'
import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { GoogleReturn } from './GoogleReturn'

const clerk = vi.hoisted(() => ({ callback: vi.fn() }))
vi.mock('@clerk/nextjs', () => ({
  useClerk: () => ({ handleRedirectCallback: clerk.callback }),
}))
vi.mock('@/lib/logger', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))

afterEach(() => vi.useRealTimers())

/** Lets so many seconds pass. */
const wait = async (seconds: number): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(seconds * 1_000)))

// Value: protects=a new account by Google can be made; fails_when=Clerk finds no place for its check for a person, or the words about a slow step take the check away while somebody answers it; no_claim=when Clerk asks.
test('the check for a person has a place after Google, and keeps it as long as it is asked', async () => {
  // Arrange
  vi.useFakeTimers()
  clerk.callback.mockReturnValue(new Promise(() => undefined))
  render(<GoogleReturn nextPath="/home" />)
  const place = document.getElementById('clerk-captcha')!
  expect(place).toBeInTheDocument()
  let height = 0
  vi.spyOn(place, 'offsetHeight', 'get').mockImplementation(() => height)
  await wait(5)

  // Act: Clerk puts the check there, and the person takes a minute.
  height = 65
  await wait(60)

  // Assert
  expect(screen.getByRole('heading', { name: 'Signing you in…' })).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent(
    'Answer the question below, and it goes on by itself.',
  )
  expect(document.getElementById('clerk-captcha')).toBe(place)

  // Act: it is answered, and nothing comes.
  height = 0
  await wait(12)

  // Assert
  expect(
    screen.getByRole('heading', { name: 'This takes longer than usual' }),
  ).toBeVisible()
  expect(document.getElementById('clerk-captcha')).toBe(place)
})

// Value: protects=somebody whose account by Google was refused learns why and can go on; fails_when=the page blames the connection and offers only a reload, which fails the same way; no_claim=every reason of the service.
test('a refused account after Google says why, and leads back with the next page', async () => {
  // Arrange
  clerk.callback.mockRejectedValue(
    new ClerkAPIResponseError('No', {
      data: [{ code: 'captcha_invalid', message: 'Words of the server' }],
      status: 400,
    }),
  )

  // Act
  render(<GoogleReturn nextPath="/skill-tree" />)

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'CoreLive could not check that you are a person.',
  )
  expect(
    screen.getByRole('link', { name: 'Back to the sign-in' }),
  ).toHaveAttribute('href', '/login?redirect_url=%2Fskill-tree')
  expect(screen.queryByText('Words of the server')).toBeNull()
})

test('a refusal without known words after Google speaks of nothing that was typed', async () => {
  // Arrange
  clerk.callback.mockRejectedValue(
    new ClerkAPIResponseError('No', {
      data: [{ code: 'something_new', message: 'Words of the server' }],
      status: 422,
    }),
  )

  // Act
  render(<GoogleReturn nextPath="/home" />)

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The sign-in service refused it, and gave no reason that we know. Go back, and choose another way.',
  )
  expect(screen.queryByText(/what you typed/)).toBeNull()
})
