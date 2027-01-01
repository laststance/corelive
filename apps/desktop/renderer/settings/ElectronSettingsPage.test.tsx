// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { ElectronSettingsPage } from './ElectronSettingsPage'
import { renderWithSettings } from './settingsTestkit'

// Global stubs and the document theme must not leak into the next test, even after a failure.
afterEach(() => {
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.theme
})

test('opens Settings with Application and the Dock icon switch first, with Account last', async () => {
  // Arrange / Act
  await renderWithSettings(<ElectronSettingsPage />)

  // Assert
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  expect(menu).toHaveValue('Application')
  expect(
    within(menu)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual([
    'Application',
    'LiveEditor',
    'Finished lines',
    'Daily lines',
    'Appearance',
    'Shortcuts & sound',
    'Categories',
    'AI agents',
    'Updates',
    'Account',
  ])
  const application = screen.getByRole('region', { name: 'Application' })
  expect(application).toBeVisible()
  expect(within(application).getAllByRole('switch')[0]).toHaveAccessibleName(
    'Hide app icon',
  )
  expect(screen.getAllByRole('region')).toEqual([application])
})

test('renders without any network request, so Settings works offline', async () => {
  // Arrange
  const fetchSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)

  // Act
  await renderWithSettings(<ElectronSettingsPage />)

  // Assert
  expect(screen.getByRole('heading', { name: 'Application' })).toBeVisible()
  expect(fetchSpy).not.toHaveBeenCalled()
})

test('applies the stored theme to the document before the first frame', async () => {
  // Arrange / Act
  await renderWithSettings(<ElectronSettingsPage />, {
    theme: 'cathedral-dark',
  })

  // Assert
  expect(document.documentElement.dataset.theme).toBe('cathedral-dark')
})

test('shows the three native switches at the values main reports', async () => {
  // Arrange / Act
  await renderWithSettings(<ElectronSettingsPage />, { openAtLogin: true })

  // Assert
  const application = screen.getByRole('region', { name: 'Application' })
  await waitFor(() =>
    expect(
      within(application).getByRole('switch', { name: 'Start at login' }),
    ).toBeChecked(),
  )
  expect(
    within(application).getByRole('switch', { name: 'Hide app icon' }),
  ).not.toBeChecked()
  expect(
    within(application).getByRole('switch', { name: 'Show in menu bar' }),
  ).toBeChecked()
})

test('keeps Start at login at its previous value when main refuses the change', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.settings.setStartAtLogin.mockResolvedValue(false)
  const toggle = screen.getByRole('switch', { name: 'Start at login' })

  // Act
  await user.click(toggle)

  // Assert
  await waitFor(() =>
    expect(fake.api.settings.setStartAtLogin).toHaveBeenCalledWith(true),
  )
  expect(toggle).not.toBeChecked()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not change this setting. Please try again.',
  )
})

test('a switch that main cannot change says so, and the next press takes the message away', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.settings.setHideAppIcon.mockRejectedValueOnce(new Error('EACCES'))
  const toggle = screen.getByRole('switch', { name: 'Hide app icon' })
  await user.click(toggle)
  expect(await screen.findByRole('alert')).toBeVisible()

  // Act
  await user.click(toggle)

  // Assert
  await waitFor(() => expect(toggle).toBeChecked())
  expect(screen.queryByRole('alert')).toBeNull()
})

// Value: protects=a switch that shows what is set; fails_when=a second press while the first one is being saved sends the same choice again, and its late failure stands under a switch that worked; no_claim=how long main takes.
test('a second press waits until the first one is saved', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  let answer = (_isSaved: boolean): void => undefined
  const promise = new Promise<boolean>((resolve) => {
    answer = resolve
  })
  fake.api.settings.setHideAppIcon.mockReturnValueOnce(promise)
  const toggle = screen.getByRole('switch', { name: 'Hide app icon' })
  await user.click(toggle)

  // Act
  await user.click(toggle)
  answer(true)

  // Assert
  await waitFor(() => expect(toggle).toBeChecked())
  expect(fake.api.settings.setHideAppIcon).toHaveBeenCalledExactlyOnceWith(true)
})

test('persists Show in menu bar through main so it survives a restart', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)

  // Act
  await user.click(screen.getByRole('switch', { name: 'Show in menu bar' }))

  // Assert
  await waitFor(() =>
    expect(fake.api.settings.setShowInMenuBar).toHaveBeenCalledWith(false),
  )
  expect(
    screen.getByRole('switch', { name: 'Show in menu bar' }),
  ).not.toBeChecked()
})

test('saves Show Today Ember to the device workspace', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'LiveEditor',
  )
  await user.click(screen.getByRole('switch', { name: 'Show Today Ember' }))

  // Assert
  await waitFor(() => expect(fake.stored.settings.showTodayEmber).toBe(true))
})

// Value: protects=the lower header that a person asks for; fails_when=Compact Header is on from the start, or a press is not saved; no_claim=how LiveEditor draws the header.
test('Compact Header is off at the start, and a press saves it', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'LiveEditor',
  )
  const toggle = screen.getByRole('switch', { name: 'Compact Header' })
  expect(toggle).not.toBeChecked()

  // Act
  await user.click(toggle)

  // Assert
  await waitFor(() =>
    expect(fake.stored.settings.liveEditorCompactHeader).toBe(true),
  )
  expect(toggle).toBeChecked()
})

// Value: protects=a switch that shows what is saved, and the way to turn it off; fails_when=Settings shows a saved Compact Header as off, cannot turn it off, or moves it from the top of its group; no_claim=how LiveEditor draws the header.
test('a saved Compact Header stands on and first around the note, and a press turns it off', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    settings: { liveEditorCompactHeader: true },
  })
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'LiveEditor',
  )
  const toggle = within(
    screen.getByRole('group', { name: 'Around the note' }),
  ).getAllByRole('switch')[0]!
  expect(toggle).toHaveAccessibleName('Compact Header')
  expect(toggle).toHaveAccessibleDescription(
    'The row of buttons above the note gets lower, and the text keeps its size.',
  )
  expect(toggle).toBeChecked()

  // Act
  await user.click(toggle)

  // Assert
  await waitFor(() =>
    expect(fake.stored.settings.liveEditorCompactHeader).toBe(false),
  )
  expect(toggle).not.toBeChecked()
})

test('calls resetPopoverSize through the preload when Reset size is pressed', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Reset size' }))

  // Assert
  await waitFor(() =>
    expect(fake.api.settings.resetPopoverSize).toHaveBeenCalledTimes(1),
  )
})

test('opens Sync details from Account, hides the Settings sections behind it, and Back returns focus to the Account heading', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />, {
    account: { needsALookCount: 2 },
  })

  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.selectOptions(menu, 'Account')
  const account = screen.getByRole('region', { name: 'Account' })
  expect(menu).toBeVisible()
  expect(account).toBeVisible()

  // Act
  await user.click(
    screen.getByRole('button', { name: '2 changes need a look' }),
  )

  // Assert: the details page replaces the sections
  expect(
    await screen.findByRole('heading', { name: 'Needs a look' }),
  ).toBeVisible()
  expect(menu).not.toBeVisible()
  expect(account).not.toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: /Back to Account/ }))

  // Assert
  expect(
    screen.getByRole('combobox', { name: 'Current settings section' }),
  ).toHaveValue('Account')
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Account' })).toHaveFocus(),
  )
})

test('Back to Account keeps focus on Sign in after sign-out completes in Sync details', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { state: 'attached' },
  })
  let finishSignOut!: () => void
  fake.api.account.signOut.mockImplementation(
    async () =>
      new Promise((resolve) => {
        finishSignOut = (): void => resolve({ status: 'signed-out' })
      }),
  )
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'Account',
  )
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )
  await user.click(screen.getByRole('button', { name: 'Sync details' }))
  await act(async () => {
    fake.setAccount({ state: 'signed-out' })
    finishSignOut()
  })

  // Act
  await user.click(screen.getByRole('button', { name: /Back to Account/ }))
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

  // Assert
  expect(screen.getByRole('button', { name: 'Sign in' })).toHaveFocus()
})

test('keeps the Dock switch value when returning from another section', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })

  // Act
  await user.click(screen.getByRole('switch', { name: 'Hide app icon' }))
  await user.selectOptions(menu, 'Categories')

  // Assert
  expect(screen.getByRole('region', { name: 'Categories' })).toBeVisible()
  expect(screen.queryByRole('switch', { name: 'Hide app icon' })).toBeNull()

  // Act
  await user.selectOptions(menu, 'Application')

  // Assert
  expect(screen.getByRole('switch', { name: 'Hide app icon' })).toBeChecked()
})

test('acknowledges the first upload notice only after Account is opened', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { state: 'attached', firstUpload: { state: 'done', count: 7 } },
  })
  expect(fake.api.account.acknowledgeFirstUpload).not.toHaveBeenCalled()

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'Account',
  )

  // Assert
  expect(
    screen.getByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
  await waitFor(() =>
    expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce(),
  )
})

test('preserves an upload notice that arrives while Sync details covers Account', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { state: 'attached', needsALookCount: 2 },
  })
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'Account',
  )
  await user.click(
    screen.getByRole('button', { name: '2 changes need a look' }),
  )

  // Act
  await act(async () => {
    fake.setAccount({ firstUpload: { state: 'done', count: 7 } })
  })

  // Assert
  expect(screen.getByRole('heading', { name: 'Needs a look' })).toBeVisible()
  expect(fake.api.account.acknowledgeFirstUpload).not.toHaveBeenCalled()

  // Act
  await user.click(screen.getByRole('button', { name: /Back to Account/ }))

  // Assert
  expect(
    screen.getByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
  await waitFor(() =>
    expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce(),
  )
})

test('reopens on Account after dismissing Sync details and preserves the Dock preference', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { needsALookCount: 2 },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.click(screen.getByRole('switch', { name: 'Hide app icon' }))
  await user.selectOptions(menu, 'Account')
  await user.click(
    screen.getByRole('button', { name: '2 changes need a look' }),
  )
  expect(
    await screen.findByRole('heading', { name: 'Needs a look' }),
  ).toBeVisible()

  // Act
  act(() => fake.hideWindow())

  // Assert
  expect(menu).toBeVisible()
  expect(menu).toHaveValue('Account')
  await user.selectOptions(menu, 'Application')
  expect(screen.getByRole('switch', { name: 'Hide app icon' })).toBeChecked()
})

// Value: protects=going on where you were, because Settings hides at every click into another window;
// fails_when=Settings starts at Application again; no_claim=the scroll position, which happy-dom has not.
test('opens again at the section that was open when it was hidden', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.selectOptions(menu, 'Shortcuts & sound')

  // Act
  act(() => fake.hideWindow())

  // Assert
  expect(menu).toHaveValue('Shortcuts & sound')
  expect(
    screen.getByRole('region', { name: 'Shortcuts & sound' }),
  ).toBeVisible()
})

test('keeps an upload pending until Account is visible after the Settings window reopens', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { state: 'attached' },
  })
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'Account',
  )
  // A hidden window reports a hidden document.
  const visibility = vi.spyOn(document, 'visibilityState', 'get')
  const show = (state: DocumentVisibilityState): void => {
    visibility.mockReturnValue(state)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }

  try {
    // Act
    show('hidden')
    act(() => fake.hideWindow())
    await act(async () =>
      fake.setAccount({ firstUpload: { state: 'done', count: 3 } }),
    )

    // Assert
    expect(fake.api.account.acknowledgeFirstUpload).not.toHaveBeenCalled()

    // Act
    show('visible')

    // Assert
    expect(
      screen.getByText('3 finished lines are on CoreLive Dashboard'),
    ).toBeVisible()
    expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce()
  } finally {
    visibility.mockRestore()
  }
})

test('resumes the Account notice on uncovering Settings without changing its selected section', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { state: 'attached' },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.selectOptions(menu, 'Account')
  const visibility = vi.spyOn(document, 'visibilityState', 'get')

  try {
    // Act
    visibility.mockReturnValue('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(async () =>
      fake.setAccount({ firstUpload: { state: 'done', count: 3 } }),
    )

    // Assert
    expect(fake.api.account.acknowledgeFirstUpload).not.toHaveBeenCalled()

    // Act
    visibility.mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Assert
    expect(menu).toHaveValue('Account')
    expect(
      screen.getByText('3 finished lines are on CoreLive Dashboard'),
    ).toBeVisible()
    expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce()
  } finally {
    visibility.mockRestore()
  }
})

// Value: protects=the row for the Chrome extension; fails_when=the switch shows a change that was not saved, or the button opens nothing; no_claim=the file itself, which chromeExtension covers.
test('the Chrome extension switch follows what main saved, and its button shows the folder', async () => {
  // Arrange
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  const { settings } = fake.api
  const user = userEvent.setup()
  const toggle = screen.getByRole('switch', { name: 'Chrome extension' })
  vi.mocked(settings.setChromeExtension).mockResolvedValueOnce(false)

  // Act
  await user.click(toggle)

  // Assert
  expect(toggle).not.toBeChecked()

  // Act
  await user.click(toggle)
  await user.click(
    screen.getByRole('button', { name: 'Show extension folder' }),
  )

  // Assert
  await waitFor(() => expect(toggle).toBeChecked())
  expect(settings.showChromeExtensionFolder).toHaveBeenCalledOnce()
})

// Value: protects=moving through Settings in a wide window, where the sections stand at the left; fails_when=a button
// opens nothing, or the menu of the narrow window shows another section; no_claim=which of the two is visible, because happy-dom has no media queries.
test('a section button opens its section, and the menu for a narrow window follows', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)
  const button = screen.getByRole('button', { name: 'Categories' })

  // Act
  await user.click(button)

  // Assert
  expect(button).toHaveAttribute('aria-current', 'page')
  expect(
    screen.getByRole('button', { name: 'Application' }),
  ).not.toHaveAttribute('aria-current')
  expect(screen.getByRole('region', { name: 'Categories' })).toBeVisible()
  expect(
    screen.getByRole('combobox', { name: 'Current settings section' }),
  ).toHaveValue('Categories')
})

// Value: protects=finding CoreLive again without an icon; fails_when=both icons go away without a word; no_claim=that macOS opens it from the Applications folder.
test('without an icon in the Dock and the menu bar, Settings says how to open CoreLive', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.liveEditor.getShortcut.mockResolvedValue('Alt+Space')
  await act(async () => window.dispatchEvent(new Event('focus')))
  const words =
    'CoreLive has no icon on the screen now. Use its shortcut, or open CoreLive from the Applications folder.'
  await user.click(screen.getByRole('switch', { name: 'Hide app icon' }))
  expect(screen.queryByText(words)).toBeNull()

  // Act
  await user.click(screen.getByRole('switch', { name: 'Show in menu bar' }))

  // Assert
  expect(await screen.findByText(words)).toBeVisible()
})

// Value: protects=finding each window setting of LiveEditor in one place; fails_when="Show on all desktops" stays in Application or goes away; no_claim=what the switches do, see PanelToggle.test.tsx.
test('the group "Window" of LiveEditor has all four settings of its window', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)

  // Act
  await user.click(screen.getByRole('button', { name: 'LiveEditor' }))

  // Assert
  const group = screen.getByRole('group', { name: 'Window' })
  expect(
    within(group).getByRole('slider', { name: 'LiveEditor window opacity' }),
  ).toBeVisible()
  for (const name of [
    'Show on all desktops',
    'Keep on top',
    'Hide when switching apps',
  ])
    expect(within(group).getByRole('switch', { name })).toBeVisible()
  expect(within(group).getAllByRole('switch')).toHaveLength(3)
})

// Value: protects=leaving Sync details with the keyboard; fails_when=its opening leaves the focus on the page, where Escape does nothing; no_claim=Escape inside an open form of a row.
test('Sync details takes the focus, and Escape goes back to Account', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)
  await user.click(screen.getByRole('button', { name: 'Account' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Sync details' }))

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Sync details' }),
  ).toHaveFocus()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.getByRole('region', { name: 'Account' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Sync details' })).toBeNull()
})

// Value: protects=knowing that step 1 for Chrome did not work; fails_when=the button stays silent; no_claim=why the folder is missing.
test('"Show extension folder" says so when the folder does not open', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.settings.showChromeExtensionFolder.mockResolvedValueOnce(false)

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Show extension folder' }),
  )

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not open the folder. Install CoreLive again from its download page.',
  )
})

// Value: protects=the way back into the app; fails_when=Settings tells somebody to use a shortcut that does not exist, or says nothing after the last one is gone; no_claim=that the icons work.
test('without a shortcut, Settings names the icon that is left, and then the Applications folder', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)
  const show = async (name: string): Promise<void> =>
    user.click(screen.getByRole('button', { name }))

  // Act / Assert
  await show('Shortcuts & sound')
  expect(screen.getByText(/^No shortcut is set\./)).toHaveTextContent(
    'No shortcut is set. Open LiveEditor from the Dock.',
  )

  // Act / Assert
  await show('Application')
  await user.click(screen.getByRole('switch', { name: 'Hide app icon' }))
  await show('Shortcuts & sound')
  expect(screen.getByText(/^No shortcut is set\./)).toHaveTextContent(
    'No shortcut is set. Open LiveEditor from its icon in the menu bar.',
  )

  // Act / Assert
  await show('Application')
  await user.click(screen.getByRole('switch', { name: 'Show in menu bar' }))
  expect(
    await screen.findByText(
      'CoreLive has no icon and no shortcut now. Open it from the Applications folder.',
    ),
  ).toBeVisible()
})

// Value: protects=the one setting that waits for Save; fails_when=somebody leaves the section and nothing says that the lines are not saved, or the mark stays after Save; no_claim=closing the window, which keeps the text.
test('Daily lines that wait for Save are marked in the list of sections until they are saved', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)
  await user.click(screen.getByRole('button', { name: 'Daily lines' }))

  // Act
  await user.type(
    screen.getByRole('textbox', { name: 'Daily lines' }),
    'Take the vitamins',
  )
  await user.click(screen.getByRole('button', { name: 'Updates' }))

  // Assert
  const marked = screen.getByRole('button', { name: 'Daily lines Not saved' })
  expect(marked).toBeVisible()

  // Act
  await user.click(marked)
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(
    await screen.findByRole('button', { name: 'Daily lines' }),
  ).toBeVisible()
})

// Value: protects=getting past the list of sections with the keyboard; fails_when=Tab stops at each of the nine sections, or the arrow keys do nothing; no_claim=the menu of a narrow window, whose keys are the Mac's own.
test('the sections are one stop for Tab, and the arrow keys move between them', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)
  screen.getByRole('button', { name: 'Application' }).focus()

  // Act
  await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}')

  // Assert
  const liveEditor = screen.getByRole('button', { name: 'LiveEditor' })
  expect(liveEditor).toHaveFocus()
  expect(liveEditor).toHaveAttribute('aria-current', 'page')
  expect(
    screen
      .getAllByRole('button')
      .filter((each) => each.closest('nav') && each.tabIndex === 0),
  ).toEqual([liveEditor])
})

// Value: protects=finding help from the app; fails_when=the button does nothing; no_claim=the page it leads to.
test('Settings leads to the documentation', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Open documentation' }))

  // Assert
  expect(fake.api.settings.openDocumentation).toHaveBeenCalledOnce()
})

// Value: protects=knowing where you are in Sync details; fails_when=the sections go away with it, or another section cannot be opened from there; no_claim=a narrow window, which has only the way back.
test('Sync details keeps the list of sections with Account marked, and another section opens from there', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<ElectronSettingsPage />)
  await user.click(screen.getByRole('button', { name: 'Account' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Sync details' }))

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Sync details' }),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Account' })).toHaveAttribute(
    'aria-current',
    'page',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Updates' }))

  // Assert
  expect(screen.queryByRole('heading', { name: 'Sync details' })).toBeNull()
  expect(screen.getByRole('region', { name: 'Updates' })).toBeVisible()
})

// Value: protects=knowing that a choice did not hold; fails_when=the words stand only in one section while the changed control is in another; no_claim=what makes the disk fail.
test('a setting that could not be saved says so in the open section', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.preferences.patch.mockRejectedValue(new Error('EACCES'))
  await user.click(screen.getByRole('button', { name: 'Finished lines' }))

  // Act
  await user.click(screen.getByRole('switch', { name: 'Clear finished lines' }))

  // Assert
  expect(
    await screen.findByText(
      'Your settings could not be saved on this Mac. Your last saved choices are kept. Please try again.',
    ),
  ).toBeVisible()
})

// Value: protects=coming back to an agent that was just connected; fails_when=a new Settings window starts with Application again; no_claim=how long main remembers: until CoreLive quits.
test('a new Settings window starts in the section that was open last', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake, unmount } = await renderWithSettings(<ElectronSettingsPage />)
  await user.click(screen.getByRole('button', { name: 'AI agents' }))
  expect(fake.api.settings.lastSection).toHaveBeenLastCalledWith('AI agents')
  unmount()

  // Act
  await renderWithSettings(<ElectronSettingsPage />, {
    lastSection: 'AI agents',
  })

  // Assert
  expect(await screen.findByRole('region', { name: 'AI agents' })).toBeVisible()
  expect(screen.queryByRole('region', { name: 'Application' })).toBeNull()
})
