// @vitest-environment happy-dom
/**
 * @fileoverview The form for the lines CoreLive adds to a note once a day.
 *
 * Value: protects=the saved list is the one the writer typed, in the category they chose; fails_when=blank
 * rows, a list beyond the limits or an unchanged form is sent, or a refused list is lost; no_claim=that the
 * lines reach the note, which dailyLines.test.ts covers.
 */
import '@testing-library/jest-dom/vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { DailyLinesSetting } from './DailyLinesSetting'
import { GENERAL_CATEGORY, renderWithSettings } from './settingsTestkit'

// A list that waits for Save outlives its window.
afterEach(() => localStorage.clear())

const WORK = {
  ...GENERAL_CATEGORY,
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Work',
  isDefault: false,
} as const
const PLANNING = {
  ...WORK,
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Planning',
  parentId: WORK.id,
}
const CATEGORIES = [GENERAL_CATEGORY, WORK, PLANNING]

test('saving sends the typed lines without blank rows, for the chosen category', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
  })
  const field = screen.getByRole('textbox', { name: 'Daily lines' })

  // Act
  await user.type(field, 'Run{Enter}{Enter}  Read 10 pages ')
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Add to' }),
    'Work / Planning',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(await screen.findByText(/^Saved\./)).toBeVisible()
  expect(fake.api.categories.command).toHaveBeenCalledExactlyOnceWith(
    1,
    expect.objectContaining({
      type: 'dailyLinesSet',
      categoryId: '00000000-0000-4000-8000-000000000003',
      lines: ['Run', '  Read 10 pages'],
    }),
  )
  expect(field).toHaveValue('Run\n  Read 10 pages')
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
})

// Value: protects=the lines that were just saved; fails_when=the form goes back to the old lines under "Saved.", and the next save writes them over the new ones; no_claim=why the window could not read them.
test('saved lines stay in the form when the window cannot read them back', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
  })
  const field = screen.getByRole('textbox', { name: 'Daily lines' })
  await user.type(field, 'Run')
  fake.api.snapshot.mockRejectedValue(new Error('The worker is starting again'))

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(await screen.findByText(/^Saved\./)).toBeVisible()
  expect(field).toHaveValue('Run')
})

// Value: protects=a daily line written with spaces before it; fails_when=the form cuts them before it saves; no_claim=what the note shows, which dailyLines covers.
// Value: protects=lines that wait for Save while CoreLive restarts for an update, or quits; fails_when=the list only lives in the window; no_claim=the store on the disk, which the hidden app shows.
test('lines that were not saved are still there after a restart, and go away with Save', async () => {
  // Arrange
  const first = await renderWithSettings(<DailyLinesSetting />)
  const user = userEvent.setup()
  await user.type(
    screen.getByRole('textbox', { name: 'Daily lines' }),
    'Take the vitamins',
  )

  // Act: CoreLive ends without a word to the window, and starts again.
  first.unmount()
  const onChanged = vi.fn()
  const { fake, unmount } = await renderWithSettings(
    <DailyLinesSetting onChanged={onChanged} />,
  )

  // Assert
  expect(screen.getByRole('textbox', { name: 'Daily lines' })).toHaveValue(
    'Take the vitamins',
  )
  expect(onChanged).toHaveBeenCalledWith(true)
  expect(fake.api.categories.command).not.toHaveBeenCalled()

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText(/^Saved\./)
  unmount()
  await renderWithSettings(<DailyLinesSetting />)

  // Assert
  expect(screen.getByRole('textbox', { name: 'Daily lines' })).toHaveValue('')
})

test('a category that was chosen but not saved leaves no mark after a restart', async () => {
  // Arrange
  const user = userEvent.setup()
  const first = await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
  })
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Add to' }),
    'Work',
  )

  // Act
  first.unmount()
  const onChanged = vi.fn()
  await renderWithSettings(<DailyLinesSetting onChanged={onChanged} />, {
    categories: CATEGORIES,
  })

  // Assert
  expect(onChanged).not.toHaveBeenCalledWith(true)
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
})

test('the spaces before a line are saved with it', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
  })
  await user.click(screen.getByRole('textbox', { name: 'Daily lines' }))
  await user.paste('Plan\n  - [ ] Read the plan  \n')

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(fake.api.categories.command).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ lines: ['Plan', '  - [ ] Read the plan'] }),
  )
})

test('the saved list is shown, and an unchanged form cannot be saved', async () => {
  // Arrange / Act
  await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
    dailyLines: { categoryId: WORK.id, lines: ['Run', 'Read'] },
  })

  // Assert
  expect(screen.getByRole('textbox', { name: 'Daily lines' })).toHaveValue(
    'Run\nRead',
  )
  const categories = screen.getByRole('combobox', { name: 'Add to' })
  expect(categories).toHaveValue('00000000-0000-4000-8000-000000000002')
  expect(
    within(categories)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['General', 'Work', 'Work / Planning'])
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
})

test('a list with too many lines is refused in the form and stays there', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />)
  const field = screen.getByRole('textbox', { name: 'Daily lines' })
  const tooMany = Array.from(
    { length: 31 },
    (_, index) => `Line ${index}`,
  ).join('\n')
  await user.click(field)
  await user.paste(tooMany)

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Use up to 30 lines of up to 255 characters.',
  )
  expect(fake.api.categories.command).not.toHaveBeenCalled()
  expect(field).toHaveValue(tooMany)
})

test('repeated lines do not count, so a list that is short without them is saved', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />)
  await user.click(screen.getByRole('textbox', { name: 'Daily lines' }))
  await user.paste('Run\n'.repeat(31))

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(await screen.findByText(/^Saved\./)).toBeVisible()
  expect(fake.api.categories.command).toHaveBeenCalledExactlyOnceWith(
    1,
    expect.objectContaining({ type: 'dailyLinesSet', lines: ['Run'] }),
  )
})

test('while the list is being saved nothing can be typed that the answer would erase', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />)
  const saved = await fake.api.categories.command(1, {
    type: 'dailyLinesSet',
    commandId: '00000000-0000-4000-8000-0000000000c1',
    categoryId: GENERAL_CATEGORY.id,
    lines: ['Run'],
  })
  let answer: (value: typeof saved) => void = () => undefined
  vi.mocked(fake.api.categories.command).mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const field = screen.getByRole('textbox', { name: 'Daily lines' })
  await user.clear(field)
  await user.type(field, 'Read')

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(field).toBeDisabled()
  expect(screen.getByRole('combobox', { name: 'Add to' })).toBeDisabled()

  // Act
  answer(saved)

  // Assert
  expect(await screen.findByText(/^Saved\./)).toBeVisible()
  expect(field).toBeEnabled()
})

test('emptying the field turns the daily lines off', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />, {
    dailyLines: { categoryId: GENERAL_CATEGORY.id, lines: ['Run'] },
  })

  // Act
  await user.clear(screen.getByRole('textbox', { name: 'Daily lines' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(await screen.findByText(/^Saved\./)).toBeVisible()
  expect(fake.api.categories.command).toHaveBeenCalledExactlyOnceWith(
    1,
    expect.objectContaining({ type: 'dailyLinesSet', lines: [] }),
  )
})

// Value: protects=the truth about where the lines go; fails_when=a category that was deleted since is still named beside Save; no_claim=where main puts the lines then.
test('after the category of the saved lines is deleted, the message names the one that gets them now', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
  })
  await user.type(screen.getByRole('textbox', { name: 'Daily lines' }), 'Run')
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Add to' }),
    'Work / Planning',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(
    await screen.findByText('Saved. Your lines go to Work / Planning.'),
  ).toBeVisible()

  // Act
  await act(async () => fake.setCategories([GENERAL_CATEGORY, WORK]))

  // Assert
  expect(screen.getByText(/^Saved\./)).toHaveTextContent(
    'Saved. Your lines go to General.',
  )
  expect(screen.getByRole('combobox', { name: 'Add to' })).toHaveDisplayValue(
    'General',
  )
})

// Value: protects=lines that somebody believes to be saved; fails_when=Escape puts the window away without a word, or keeps it although nothing waits; no_claim=that the page then closes the window, which ElectronSettingsPage.test.tsx covers.
test('Escape with unsaved lines says what to press first, and goes on when nothing waits', async () => {
  // Arrange
  const user = userEvent.setup()
  const wentOn = vi.fn()
  await renderWithSettings(
    // The page listens around the sections.
    <div onKeyDown={(event) => event.key === 'Escape' && wentOn()}>
      <DailyLinesSetting />
    </div>,
    { categories: CATEGORIES },
  )
  await user.type(screen.getByRole('textbox', { name: 'Daily lines' }), 'Run')

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(
    screen.getByText(
      'This form has a change that is not saved. Press Save or Cancel first.',
    ),
  ).toBeVisible()
  expect(wentOn).not.toHaveBeenCalled()

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.keyboard('{Escape}')

  // Assert
  expect(wentOn).toHaveBeenCalledOnce()
})

// Value: protects=saving the list after its category was deleted; fails_when=the form shows one category and sends the deleted one, which is refused; no_claim=where main puts the lines.
test('a chosen category that is deleted meanwhile gives way to the default one', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
  })
  const list = screen.getByRole('combobox', { name: 'Add to' })
  await user.selectOptions(list, 'Work')
  await user.type(screen.getByRole('textbox', { name: 'Daily lines' }), 'Run')
  await act(async () => fake.setCategories([GENERAL_CATEGORY]))

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(list).toHaveValue('00000000-0000-4000-8000-000000000001')
  expect(fake.api.categories.command).toHaveBeenCalledWith(
    1,
    expect.objectContaining({
      type: 'dailyLinesSet',
      categoryId: '00000000-0000-4000-8000-000000000001',
    }),
  )
})

// Value: protects=the saved list from a change that somebody does not want; fails_when=the only way back is to undo the typing by hand, or the canceled lines are there again after a restart; no_claim=none beyond protects.
test('Cancel brings the saved lines back, and is there only while something waits for Save', async () => {
  // Arrange
  const user = userEvent.setup()
  const onChanged = vi.fn()
  const { unmount } = await renderWithSettings(
    <DailyLinesSetting onChanged={onChanged} />,
    {
      categories: CATEGORIES,
      dailyLines: { categoryId: WORK.id, lines: ['Run'] },
    },
  )
  const field = screen.getByRole('textbox', { name: 'Daily lines' })
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  await user.type(field, '{Enter}Read')
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Add to' }),
    'General',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))

  // Assert
  expect(field).toHaveValue('Run')
  expect(field).toHaveFocus()
  expect(screen.getByRole('combobox', { name: 'Add to' })).toHaveDisplayValue(
    'Work',
  )
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  expect(onChanged).toHaveBeenLastCalledWith(false)

  // Act
  unmount()
  await renderWithSettings(<DailyLinesSetting />, {
    categories: CATEGORIES,
    dailyLines: { categoryId: WORK.id, lines: ['Run'] },
  })

  // Assert
  expect(screen.getByRole('textbox', { name: 'Daily lines' })).toHaveValue(
    'Run',
  )
})
