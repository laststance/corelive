import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { DragDropProvider } from '@dnd-kit/react'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { DragOverlayCard } from './components/DragOverlayCard'
import { NodePopover } from './components/NodePopover'
import { TaskPoolDrawer } from './components/TaskPoolDrawer'

// These surfaces render outside the page wrapper. Without their own color scope every
// --st-* value is empty and the surface turns transparent over the tree.
let stylesheet: HTMLStyleElement

beforeEach(() => {
  stylesheet = document.createElement('style')
  stylesheet.textContent = readFileSync(
    resolve(process.cwd(), 'src/app/(main)/skill-tree/styles.css'),
    'utf-8',
  )
  document.head.append(stylesheet)
  document.documentElement.setAttribute('data-theme', 'light')
})

afterEach(() => {
  stylesheet.remove()
  document.documentElement.removeAttribute('data-theme')
})

/** Reads a Skill Tree color as the browser resolves it on one element. */
const readColor = (element: Element, name: string): string =>
  getComputedStyle(element).getPropertyValue(name).trim()

test('the skill popover has an opaque parchment background over the tree', () => {
  // Arrange / Act
  render(
    <NodePopover
      open
      onOpenChange={() => {}}
      node={{ id: 1, name: 'APIs', xp: 20 }}
      assignedTodos={[]}
      onUnassign={() => {}}
    >
      <button>Trigger</button>
    </NodePopover>,
  )

  // Assert
  expect(readColor(screen.getByRole('dialog'), '--st-bg-mid')).toBe('#e8d9b0')
})

test('the task drawer has an opaque parchment background over the tree', () => {
  // Arrange / Act
  render(
    <DragDropProvider>
      <TaskPoolDrawer
        todos={[{ id: 1, text: 'Fix login bug' }]}
        open
        onOpenChange={() => {}}
      />
    </DragDropProvider>,
  )

  // Assert
  expect(readColor(screen.getByRole('dialog'), '--st-bg-mid')).toBe('#e8d9b0')
})

test('the task card stays opaque while it is dragged across the tree', () => {
  // Arrange / Act
  render(<DragOverlayCard text="Fix login bug" />)

  // Assert
  expect(readColor(screen.getByText('Fix login bug'), '--st-surface')).toBe(
    '#ddc89c',
  )
})
