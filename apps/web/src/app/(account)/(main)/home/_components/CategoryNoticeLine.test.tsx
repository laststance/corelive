import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { setCategoryNotice } from '@/lib/categoryNotice'

import { CategoryNoticeLine } from './CategoryNoticeLine'

const { update } = vi.hoisted(() => ({ update: vi.fn() }))
vi.mock('@/hooks/useCategoryMutations', () => ({
  useCategoryMutations: () => ({
    deleteMutation: { mutateAsync: vi.fn() },
    updateMutation: { mutateAsync: update },
    restoreMutation: { mutateAsync: vi.fn() },
  }),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// Value: protects=one Undo is sent once, and its refusal is read; fails_when=the line on the next page offers an Undo that is on its way already, or the reason of a refusal is lost with the page; no_claim=the server.
test('an Undo that is on its way stays so on the next page, and its refusal shows there', async () => {
  // Arrange: the sidebar has the line on most pages, and EXP+ has one of its own.
  const user = userEvent.setup()
  const client = new QueryClient()
  const answer = Promise.withResolvers<never>()
  update.mockReturnValue(answer.promise)
  setCategoryNotice(client, {
    text: 'Work is called Job now.',
    undo: {
      kind: 'edit',
      id: 3,
      before: { name: 'Work' },
      after: { name: 'Job' },
    },
  })
  const show = (page: string) => (
    <QueryClientProvider client={client}>
      <CategoryNoticeLine key={page} />
    </QueryClientProvider>
  )
  const { rerender } = render(show('Dashboard'))
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Act
  rerender(show('EXP+'))
  await user.click(screen.getByRole('button', { name: 'Undoing…' }))

  // Assert
  expect(update).toHaveBeenCalledTimes(1)

  // Act
  answer.reject(new Error('socket hang up'))

  // Assert
  expect(await screen.findByRole('button', { name: 'Undo' })).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent(
    /^Work is called Job now\..+/,
  )
})

// Value: protects=a message that was read goes; fails_when=the news of a change stay at the end of the sidebar until the next one; no_claim=a way back after it was put away.
test('the news of a change can be put away', async () => {
  // Arrange
  const client = new QueryClient()
  setCategoryNotice(client, {
    text: 'Garden is added.',
    undo: { kind: 'create', id: 9, after: { name: 'Garden' } },
  })
  render(
    <QueryClientProvider client={client}>
      <CategoryNoticeLine />
    </QueryClientProvider>,
  )

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Put this message away' }),
  )

  // Assert
  expect(screen.queryByText('Garden is added.')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(screen.getByRole('status')).toHaveFocus()
})
