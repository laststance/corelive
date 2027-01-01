// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type {
  OfflineEditorAPI,
  OfflineRecoveryPreview,
} from '@corelive/desktop-contract/offline-editor-api'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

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

// Value: protects=a next step for somebody whose notes do not open; fails_when=Retry ends without a way on, or the help cannot be reached; no_claim=the page of the help.
test('after a Retry that does not help, the recovery copy and the help are the ways on', async () => {
  // Arrange
  const user = userEvent.setup()
  const openDocumentation = vi.fn(async () => undefined)
  render(
    <NativeStateScene
      snapshot={{ phase: 'recovery', generation: 1, canRecover: true }}
      host={{ ...host, retry: async () => undefined, openDocumentation }}
      close={async () => undefined}
    />,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Retry' }))

  // Assert
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Still could not open your writing. Your files are safe. The recovery copy can open instead.',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Help' }))

  // Assert
  expect(openDocumentation).toHaveBeenCalledOnce()
})

// Value: protects=choosing the recovery copy with open eyes; fails_when=the finished lines or the age of the copy are left out; no_claim=what main reads from the file.
test('the preview of a recovery copy names its notes, its finished lines and its age', async () => {
  // Arrange
  const user = userEvent.setup()
  const preview = {
    savedAt: new Date(2026, 11, 30, 21, 5).getTime(),
    workspace: { categories: [{ id: 'a', name: 'General', parentId: null }] },
    notes: [{ categoryId: 'a', lineCount: 1, firstLines: ['Pay the rent'] }],
    otherTextCount: 0,
    finishedLines: { count: 12, newest: 'Water the plants' },
  } as unknown as OfflineRecoveryPreview
  render(
    <NativeStateScene
      snapshot={{ phase: 'recovery', generation: 1, canRecover: true }}
      host={{ ...host, previewRecovery: async () => preview }}
      close={async () => undefined}
    />,
  )

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Preview recovery copy' }),
  )

  // Assert
  const shown = await screen.findByRole('region', {
    name: 'Recovery copy preview',
  })
  expect(shown).toHaveTextContent('Written on December 30, 2026 at 21:05')
  expect(shown).toHaveTextContent('General1 linePay the rent')
  expect(shown).toHaveTextContent('Finished lines12Newest: Water the plants')
})

// Value: protects=files that did not open; fails_when=the filled button leads to a copy that brings nothing back; no_claim=what makes a copy empty.
test('an empty recovery copy says so, and the files come first', async () => {
  // Arrange
  const user = userEvent.setup()
  const showFiles = vi.fn(async () => undefined)
  const preview = {
    savedAt: 0,
    workspace: { categories: [{ id: 'a', name: 'General', parentId: null }] },
    notes: [{ categoryId: 'a', lineCount: 0, firstLines: [] }],
    otherTextCount: 0,
    finishedLines: { count: 0, newest: null },
  } as unknown as OfflineRecoveryPreview
  render(
    <NativeStateScene
      snapshot={{ phase: 'recovery', generation: 1, canRecover: true }}
      host={{ ...host, showFiles, previewRecovery: async () => preview }}
      close={async () => undefined}
    />,
  )

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Preview recovery copy' }),
  )

  // Assert
  expect(
    await screen.findByText(
      'This copy is empty. Export your files before you use it.',
    ),
  ).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Show old files' }))

  // Assert
  expect(showFiles).toHaveBeenCalledOnce()
})

// Value: protects=a copy whose only writing is in a deleted category; fails_when=it is called empty and a person gives it up; no_claim=which texts main counts, see WorkspaceWorkerClient.test.ts.
test('a recovery copy that only has other texts is not called empty', async () => {
  // Arrange
  const user = userEvent.setup()
  const preview = {
    savedAt: 0,
    workspace: { categories: [{ id: 'a', name: 'General', parentId: null }] },
    notes: [{ categoryId: 'a', lineCount: 0, firstLines: [] }],
    otherTextCount: 2,
    finishedLines: { count: 0, newest: null },
  } as unknown as OfflineRecoveryPreview
  render(
    <NativeStateScene
      snapshot={{ phase: 'recovery', generation: 1, canRecover: true }}
      host={{ ...host, previewRecovery: async () => preview }}
      close={async () => undefined}
    />,
  )

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Preview recovery copy' }),
  )

  // Assert
  const shown = await screen.findByRole('region', {
    name: 'Recovery copy preview',
  })
  expect(shown).toHaveTextContent('Other texts2')
  expect(shown).not.toHaveTextContent('This copy is empty')
})

// Value: protects=the keyboard and the screen reader on the one screen where writing seems lost; fails_when=nothing has the focus at
// the start, or Escape does not leave the preview; no_claim=what the preview shows.
test('recovery starts at its title, and Escape goes back from the preview', async () => {
  // Arrange
  const user = userEvent.setup()
  const preview: OfflineRecoveryPreview = {
    workspace: {
      categories: [],
    } as unknown as OfflineRecoveryPreview['workspace'],
    savedAt: Date.UTC(2026, 11, 31),
    notes: [],
    otherTextCount: 0,
    finishedLines: { count: 1, newest: 'Water the plants' },
  }
  render(
    <NativeStateScene
      snapshot={{ phase: 'recovery', generation: 1, canRecover: true }}
      host={{ ...host, previewRecovery: async () => preview }}
      close={async () => undefined}
    />,
  )
  const title = screen.getByRole('heading', {
    name: 'Your writing needs recovery',
  })
  expect(title).toHaveFocus()
  await user.tab()
  await user.click(
    screen.getByRole('button', { name: 'Preview recovery copy' }),
  )
  expect(await screen.findByText('Newest: Water the plants')).toBeVisible()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.queryByText('Newest: Water the plants')).toBeNull()
  await waitFor(() => expect(title).toHaveFocus())
})
