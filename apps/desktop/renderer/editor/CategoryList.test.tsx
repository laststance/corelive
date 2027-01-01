// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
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

// Value: protects=the writing in a category that was deleted elsewhere; fails_when=the list leaves it out because it stands
// in a category that is inside another one by now, so that nobody can open the note; no_claim=how the file got there.
test('the list shows a deleted category with writing also when it stands on a third level', () => {
  // Arrange: a file of 0.39.0. Garden went into General on the website, and Work stood in it.
  const [general, work] = CATEGORIES
  const garden = {
    ...general!,
    id: 'garden',
    name: 'Garden',
    isDefault: false,
    parentId: 'general',
  }
  render(
    <SharedCategoryPicker
      categories={[
        general!,
        garden,
        { ...work!, parentId: 'garden', removed: true },
      ]}
      activeCategoryId="general"
      onCategoryValueChange={vi.fn()}
    />,
  )

  // Act
  fireEvent.click(screen.getByRole('combobox'))

  // Assert
  expect(screen.getByText('Work (deleted)')).toBeVisible()
})

// Value: protects=the category of a finished line; fails_when=a key after Escape still chooses in the menu that fades out;
// no_claim=the menu of the note, which gives the keyboard back to the note.
test('Enter right after Escape moves no finished line, because the button has the focus again', () => {
  // Arrange: another category is highlighted
  const move = vi.fn()
  render(
    <CategoryMenu
      categories={CATEGORIES}
      currentId="general"
      onChoose={move}
    />,
  )
  const openMenu = (): void =>
    void fireEvent.click(
      screen.getByRole('button', { name: 'Change category' }),
    )
  openMenu()
  const search = screen.getByRole('combobox', { name: 'Search categories' })
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  expect(screen.getByRole('option', { name: 'Work' })).toHaveAttribute(
    'aria-selected',
    'true',
  )

  // Act
  fireEvent.keyDown(search, { key: 'Escape' })
  expect(search).toBeVisible()
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' })

  // Assert
  expect(move).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Change category' })).toHaveFocus()
})

// Value: protects=the first letters in a menu that opens again at once; fails_when=the one before it, which gives the
// focus back a moment after it is gone, takes it from the new one; no_claim=nothing beyond protects.
test('the menu of a finished line keeps the focus when it opens again right after it is gone', async () => {
  // Arrange: a menu that goes without fading
  vi.mocked(window.getComputedStyle).mockRestore()
  render(
    <CategoryMenu
      categories={CATEGORIES}
      currentId="general"
      onChoose={vi.fn()}
    />,
  )
  const press = (): void =>
    void fireEvent.click(
      screen.getByRole('button', { name: 'Change category' }),
    )
  press()

  // Act
  press()
  expect(screen.queryByRole('combobox')).toBeNull()
  press()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

  // Assert
  expect(
    screen.getByRole('combobox', { name: 'Search categories' }),
  ).toHaveFocus()
})
