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
    'Appearance',
    'Shortcuts & Sound',
    'Categories',
    'AI agents',
    'Updates',
    'Account',
  ])
  const application = screen.getByRole('region', { name: 'Application' })
  expect(application).toBeVisible()
  expect(within(application).getAllByRole('switch')[0]).toHaveAccessibleName(
    'Hide App Icon',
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
      within(application).getByRole('switch', { name: 'Start at Login' }),
    ).toBeChecked(),
  )
  expect(
    within(application).getByRole('switch', { name: 'Hide App Icon' }),
  ).not.toBeChecked()
  expect(
    within(application).getByRole('switch', { name: 'Show in Menu Bar' }),
  ).toBeChecked()
})

test('keeps Start at Login at its previous value when main refuses the change', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.settings.setStartAtLogin.mockResolvedValue(false)
  const toggle = screen.getByRole('switch', { name: 'Start at Login' })

  // Act
  await user.click(toggle)

  // Assert
  await waitFor(() =>
    expect(fake.api.settings.setStartAtLogin).toHaveBeenCalledWith(true),
  )
  expect(toggle).not.toBeChecked()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not change this setting.',
  )
})

test('a switch that main cannot change says so, and the next press takes the message away', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.settings.setHideAppIcon.mockRejectedValueOnce(new Error('EACCES'))
  const toggle = screen.getByRole('switch', { name: 'Hide App Icon' })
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
  const toggle = screen.getByRole('switch', { name: 'Hide App Icon' })
  await user.click(toggle)

  // Act
  await user.click(toggle)
  answer(true)

  // Assert
  await waitFor(() => expect(toggle).toBeChecked())
  expect(fake.api.settings.setHideAppIcon).toHaveBeenCalledExactlyOnceWith(true)
})

test('persists Show in Menu Bar through main so it survives a restart', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)

  // Act
  await user.click(screen.getByRole('switch', { name: 'Show in Menu Bar' }))

  // Assert
  await waitFor(() =>
    expect(fake.api.settings.setShowInMenuBar).toHaveBeenCalledWith(false),
  )
  expect(
    screen.getByRole('switch', { name: 'Show in Menu Bar' }),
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

test('calls resetPopoverSize through the preload when Restore default size is pressed', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Restore default size' }))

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
  await user.click(screen.getByRole('button', { name: /Back to Settings/ }))

  // Assert
  expect(
    screen.getByRole('combobox', { name: 'Current settings section' }),
  ).toHaveValue('Account')
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Account' })).toHaveFocus(),
  )
})

test('Back to Settings keeps focus on Sign in after sign-out completes in Sync details', async () => {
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
  await user.click(screen.getByRole('button', { name: /Back to Settings/ }))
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
  await user.click(screen.getByRole('switch', { name: 'Hide App Icon' }))
  await user.selectOptions(menu, 'Categories')

  // Assert
  expect(screen.getByRole('region', { name: 'Categories' })).toBeVisible()
  expect(screen.queryByRole('switch', { name: 'Hide App Icon' })).toBeNull()

  // Act
  await user.selectOptions(menu, 'Application')

  // Assert
  expect(screen.getByRole('switch', { name: 'Hide App Icon' })).toBeChecked()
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
  expect(screen.getByText('7 keeps are on your Dashboard')).toBeVisible()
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
  await user.click(screen.getByRole('button', { name: /Back to Settings/ }))

  // Assert
  expect(screen.getByText('7 keeps are on your Dashboard')).toBeVisible()
  await waitFor(() =>
    expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce(),
  )
})

test('reopens on Application after dismissing Sync details and preserves the Dock preference', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { needsALookCount: 2 },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.click(screen.getByRole('switch', { name: 'Hide App Icon' }))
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
  expect(menu).toHaveValue('Application')
  expect(screen.getByRole('switch', { name: 'Hide App Icon' })).toBeChecked()
})

test('keeps an upload pending until Account is visible after the Settings window reopens', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { state: 'attached' },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.selectOptions(menu, 'Account')

  // Act
  act(() => fake.hideWindow())
  await act(async () =>
    fake.setAccount({ firstUpload: { state: 'done', count: 3 } }),
  )

  // Assert
  expect(menu).toHaveValue('Application')
  expect(fake.api.account.acknowledgeFirstUpload).not.toHaveBeenCalled()

  // Act
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(screen.getByText('3 keeps are on your Dashboard')).toBeVisible()
  expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce()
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
    expect(screen.getByText('3 keeps are on your Dashboard')).toBeVisible()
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
    screen.getByRole('button', { name: 'Show Extension Folder' }),
  )

  // Assert
  await waitFor(() => expect(toggle).toBeChecked())
  expect(settings.showChromeExtensionFolder).toHaveBeenCalledOnce()
})
