// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test } from 'vitest'

import { NativeStateScene } from './NativeStateScene'

afterEach(() => cleanup())

// The scene only calls host members on click, so an empty host is enough for rendering checks.
const host = {} as OfflineEditorAPI

test('recovery still offers Retry, Export files and Preview recovery copy', () => {
  // Arrange
  const snapshot = {
    phase: 'recovery',
    generation: 1,
    canRecover: true,
  } as const

  // Act
  render(
    <NativeStateScene
      snapshot={snapshot}
      host={host}
      close={async () => undefined}
    />,
  )

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Your writing needs recovery' }),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Export files' })).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Preview recovery copy' }),
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
})

test('opening is a plain loading state without a Sign in button', () => {
  // Arrange
  const snapshot = { phase: 'opening', generation: 1 } as const

  // Act
  render(
    <NativeStateScene
      snapshot={snapshot}
      host={host}
      close={async () => undefined}
    />,
  )

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Opening your writing…', level: 1 }),
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
})

// Value: protects=knowing that Retry did something; fails_when=a press that did not help changes nothing on the screen; no_claim=what main tries.
test('Retry that does not help says so, and that the files are safe', async () => {
  // Arrange
  const user = userEvent.setup()
  render(
    <NativeStateScene
      snapshot={{ phase: 'recovery', generation: 1 }}
      host={{ ...host, retry: async () => undefined }}
      close={async () => undefined}
    />,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Retry' }))

  // Assert
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Still could not open your writing. Your files are safe.',
  )
})
