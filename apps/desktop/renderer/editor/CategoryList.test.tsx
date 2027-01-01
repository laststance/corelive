// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { CategoryMenu } from '../CategoryMenu'

import { SharedCategoryPicker } from './SharedCategoryPicker'

const CATEGORIES = [
  { id: 'general', name: 'General' },
  { id: 'work', name: 'Work' },
].map((category) => ({
  ...category,
  color: 'blue' as const,
  isDefault: category.id === 'general',
  parentId: null,
  removed: false,
  notesOnly: false,
  historical: false,
  file: null,
  fieldRevisions: { name: 0, color: 0, parentLocalId: 0 },
}))

beforeEach(() => {
  // cmdk measures and scrolls its list; happy-dom implements neither.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  )
  onTestFinished(() => void vi.unstubAllGlobals())
  Element.prototype.scrollIntoView = vi.fn()
  // A closed menu stays in the page while it fades out, which happy-dom does not do by itself.
  const read = window.getComputedStyle.bind(window)
  const fade = vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (element) =>
      new Proxy(read(element), {
        get: (style, name) =>
          name === 'animationName'
            ? `fade-${element.getAttribute('data-state')}`
            : Reflect.get(style, name, style),
      }),
  )
  onTestFinished(() => fade.mockRestore())
})

afterEach(cleanup)

// Value: protects=the letters that somebody types into the search of a menu; fails_when=a menu that opens again while it
// fades out gives its field no focus, so that the letters go into the note or nowhere, or still has the old word;
// no_claim=how long it fades, which apps/desktop/e2e/categories.test.ts has for real.
test.each([
  {
    menu: 'of the note',
    role: 'combobox',
    button: 'Writing category: General',
    element: (
      <SharedCategoryPicker
        categories={CATEGORIES}
        activeCategoryId="general"
        onCategoryValueChange={vi.fn()}
      />
    ),
  },
  {
    menu: 'of a finished line',
    role: 'button',
    button: 'Change category',
    element: (
      <CategoryMenu
        categories={CATEGORIES}
        currentId="general"
        onChoose={vi.fn()}
      />
    ),
  },
])(
  'the category menu $menu starts anew when it opens again while it fades out',
  ({ role, button, element }) => {
    // Arrange: an open menu with a word in its search
    render(element)
    const press = (): void => {
      const trigger = screen.getByRole(role, { name: button })
      trigger.focus()
      fireEvent.click(trigger)
    }
    press()
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Search categories' }),
      { target: { value: 'wor' } },
    )

    // Act
    press()
    expect(
      screen.getByRole('combobox', { name: 'Search categories' }),
    ).toBeVisible()
    press()

    // Assert
    const search = screen.getByRole('combobox', { name: 'Search categories' })
    expect(search).toHaveFocus()
    expect(search).toHaveValue('')
  },
)
