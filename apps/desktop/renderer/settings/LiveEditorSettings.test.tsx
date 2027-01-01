// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { LiveEditorSettings } from './LiveEditorSettings'

const getOpacityMock = vi.fn()
const setOpacityMock = vi.fn()
const getShortcutMock = vi.fn()
const setShortcutMock = vi.fn()
const getShortcutSecondaryMock = vi.fn()
const setShortcutSecondaryMock = vi.fn()
const openConfigMock = vi.fn()

type LiveEditorBridge = {
  getOpacity: () => Promise<number>
  setOpacity: (value: number) => Promise<number>
  getShortcut: () => Promise<string>
  setShortcut: (accelerator: string) => Promise<boolean>
  getShortcutSecondary: () => Promise<string>
  setShortcutSecondary: (accelerator: string) => Promise<boolean>
}

type ConfigBridge = {
  open: () => Promise<boolean>
}

/**
 * Defines the preload bridge shape the Settings card expects during renderer tests.
 *
 * @param api - Fake Electron preload API, or undefined for a web renderer.
 * @returns Nothing; mutates the happy-dom window object for this test.
 * @example
 * installElectronAPI({ liveEditor: fakeBridge })
 */
function installElectronAPI(
  api:
    | {
        liveEditor?: Partial<LiveEditorBridge>
        config?: Partial<ConfigBridge>
      }
    | undefined,
): void {
  Object.defineProperty(window, 'settingsAPI', {
    configurable: true,
    writable: true,
    value: api,
  })
}

/**
 * Installs a successful LiveEditor preload bridge so loading can advance to ready state.
 *
 * @param saved - Persisted settings returned by the main process mocks.
 * @returns Nothing; prepares all LiveEditor mocks for a component render.
 * @example
 * installLiveEditorBridge({ opacity: 0.7, shortcut: 'CommandOrControl+Shift+B' })
 */
function installLiveEditorBridge(saved: {
  opacity: number
  shortcut: string
  /**
   * Second-slot accelerator. Omit to simulate an OLD preload that predates the
   * two-slot bridge — the card must then render a single capture box.
   */
  secondaryShortcut?: string
}): void {
  getOpacityMock.mockResolvedValue(saved.opacity)
  setOpacityMock.mockResolvedValue(saved.opacity)
  getShortcutMock.mockResolvedValue(saved.shortcut)
  setShortcutMock.mockResolvedValue(true)
  openConfigMock.mockResolvedValue(true)

  installElectronAPI({
    liveEditor: {
      getOpacity: getOpacityMock,
      setOpacity: setOpacityMock,
      getShortcut: getShortcutMock,
      setShortcut: setShortcutMock,
      // Only a bridge that reports a second slot gets the second-slot methods.
      ...(saved.secondaryShortcut === undefined
        ? {}
        : {
            getShortcutSecondary: getShortcutSecondaryMock,
            setShortcutSecondary: setShortcutSecondaryMock,
          }),
    },
    config: {
      open: openConfigMock,
    },
  })

  getShortcutSecondaryMock.mockResolvedValue(saved.secondaryShortcut ?? '')
  setShortcutSecondaryMock.mockResolvedValue(true)
}

/** Mirrors the Settings page's separated slots so error locality is observable.
 * @example renderSplitSettings()
 */
function renderSplitSettings(): void {
  render(
    <LiveEditorSettings>
      {(controls) => (
        <>
          <section aria-label="LiveEditor">{controls.opacity}</section>
          <section aria-label="Shortcuts & sound">{controls.shortcuts}</section>
          <section aria-label="General">{controls.config}</section>
        </>
      )}
    </LiveEditorSettings>,
  )
}

describe('LiveEditorSettings', () => {
  beforeEach(() => {
    getOpacityMock.mockReset()
    setOpacityMock.mockReset()
    getShortcutMock.mockReset()
    setShortcutMock.mockReset()
    getShortcutSecondaryMock.mockReset()
    setShortcutSecondaryMock.mockReset()
    openConfigMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('shows saved LiveEditor settings after loading without changing hook order', async () => {
    // Arrange: the preload bridge resolves and flips the card from loading to ready.
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: 'Alt+Space',
    })
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {})

    // Act
    render(<LiveEditorSettings />)

    // Assert: the ready UI renders; the old conditional useMemo crash would abort here.
    expect(await screen.findByText('Window opacity')).toBeInTheDocument()
    expect(screen.getByText('70%')).toBeInTheDocument()
    // The capture box renders the bound chord as a macOS glyph, not the raw
    // "Alt+Space" accelerator string.
    expect(screen.getByLabelText('Shortcut')).toHaveTextContent('⌥ space')
    expect(consoleErrorSpy).not.toHaveBeenCalledWith(
      expect.stringContaining(
        'React has detected a change in the order of Hooks',
      ),
    )
  })

  test('binds a second key to the same toggle without disturbing the first', async () => {
    // Arrange: a desktop app whose bridge carries both slots.
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: 'Alt+Space',
      secondaryShortcut: '',
    })
    render(<LiveEditorSettings />)
    const secondBox = await screen.findByLabelText('Second shortcut')

    // Act: record ⌘3 into the SECOND box.
    fireEvent.click(secondBox)
    fireEvent.keyDown(secondBox, { code: 'Digit3', metaKey: true })

    // Assert: the second slot took the new chord and the first kept its own.
    expect(setShortcutSecondaryMock).toHaveBeenCalledWith('CommandOrControl+3')
    expect(setShortcutMock).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Shortcut')).toHaveTextContent('⌥ space')
  })

  test('hides the second shortcut box on a desktop app whose preload predates it', async () => {
    // Arrange: an installed app updates its web bundle before its preload, so the
    // bridge can carry the first slot only. Offering a box that cannot persist
    // would silently swallow the user's chord.
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: 'Alt+Space',
    })

    // Act
    render(<LiveEditorSettings />)

    // Assert: the first box still works; the second is not offered at all.
    expect(await screen.findByLabelText('Shortcut')).toHaveTextContent(
      '⌥ space',
    )
    expect(screen.queryByLabelText('Second shortcut')).not.toBeInTheDocument()
  })

  // Value: protects=copying and pasting in every other app; fails_when=a key that all apps need, or the key of the other slot, is saved; no_claim=keys that only some apps use.
  test.each([
    [
      'KeyC',
      { metaKey: true },
      'Every app needs ⌘C for itself. Choose other keys.',
    ],
    [
      'Space',
      { altKey: true },
      'The other shortcut has these keys already. Choose other keys.',
    ],
  ])(
    'refuses %s for the second shortcut and says why in its row',
    async (code, modifier, reason) => {
      // Arrange
      installLiveEditorBridge({
        opacity: 0.7,
        shortcut: 'Alt+Space',
        secondaryShortcut: '',
      })
      render(<LiveEditorSettings />)
      const secondBox = await screen.findByLabelText('Second shortcut')

      // Act
      fireEvent.click(secondBox)
      fireEvent.keyDown(secondBox, { code, ...modifier })

      // Assert
      expect(await screen.findByRole('alert')).toHaveTextContent(reason)
      expect(setShortcutSecondaryMock).not.toHaveBeenCalled()
      expect(secondBox).toHaveTextContent('Press keys…')

      // Act
      fireEvent.keyDown(secondBox, { code: 'Escape' })

      // Assert
      expect(secondBox).toHaveTextContent('Click to set')
      expect(screen.queryByRole('alert')).toBeNull()
    },
  )

  // Value: protects=a reason that is still true, and the place of the keyboard; fails_when=Reset leaves the old refusal of the other row, or loses the focus because no key was set; no_claim=other settings with a Reset.
  test('Reset of an empty shortcut takes the refusal of the second one away and keeps the focus', async () => {
    // Arrange
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: '',
      secondaryShortcut: '',
    })
    render(<LiveEditorSettings />)
    const secondBox = await screen.findByLabelText('Second shortcut')
    fireEvent.click(secondBox)
    fireEvent.keyDown(secondBox, { code: 'KeyC', metaKey: true })
    expect(await screen.findByRole('alert')).toBeVisible()

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Reset Shortcut' }))

    // Assert
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.getByLabelText('Shortcut')).toHaveFocus()
  })

  test('reverts the binding and explains why when the captured chord is already in use', async () => {
    // Arrange: load with Alt+Space bound, then make the next register attempt fail.
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: 'Alt+Space',
    })
    renderSplitSettings()
    const box = await screen.findByLabelText('Shortcut')
    expect(box).toHaveTextContent('⌥ space')
    // The main process rejects the next accelerator as already registered.
    setShortcutMock.mockResolvedValueOnce(false)

    // Act: record a new chord (⌘3) that gets refused.
    fireEvent.click(box)
    fireEvent.keyDown(box, { code: 'Digit3', metaKey: true })

    // Assert: the conflict copy appears and the box rolls back to the last
    // accepted binding rather than keeping the rejected ⌘3.
    expect(
      await within(
        screen.getByRole('region', { name: 'Shortcuts & sound' }),
      ).findByRole('alert'),
    ).toHaveTextContent('Another app uses ⌘3. Choose other keys.')
    expect(
      within(screen.getByRole('region', { name: 'LiveEditor' })).queryByRole(
        'alert',
      ),
    ).toBeNull()
    expect(
      within(screen.getByRole('region', { name: 'General' })).queryByRole(
        'alert',
      ),
    ).toBeNull()

    // Act: nobody wants other keys.
    fireEvent.keyDown(box, { code: 'Escape' })

    // Assert
    expect(box).toHaveTextContent('⌥ space')
  })

  // Value: protects=Spotlight for every other app; fails_when=its keys can become the shortcut without a word; no_claim=the list of keys, see mac-shortcuts.test.ts.
  test('refuses keys that macOS needs, and says what for', async () => {
    // Arrange
    installLiveEditorBridge({ opacity: 1, shortcut: 'Alt+Space' })
    render(<LiveEditorSettings />)
    const box = await screen.findByRole('button', { name: 'Shortcut' })

    // Act
    fireEvent.click(box)
    fireEvent.keyDown(box, { key: ' ', code: 'Space', metaKey: true })

    // Assert
    expect(
      await screen.findByText(
        'macOS uses ⌘ space for Spotlight. Choose other keys.',
      ),
    ).toBeVisible()
    expect(setShortcutMock).not.toHaveBeenCalled()

    // Act
    fireEvent.keyDown(box, { code: 'Escape' })

    // Assert
    expect(box).toHaveAccessibleDescription(/⌥ space/)
  })

  // Value: protects=a way back to the first key; fails_when=a changed or removed shortcut has none, or it is offered with nothing to bring back; no_claim=none beyond protects.
  test('a changed shortcut has a Reset that brings back ⌥ space and then goes away', async () => {
    // Arrange
    installLiveEditorBridge({
      opacity: 1,
      shortcut: 'CommandOrControl+Shift+B',
    })
    render(<LiveEditorSettings />)

    // Act
    fireEvent.click(
      await screen.findByRole('button', { name: 'Reset Shortcut' }),
    )

    // Assert
    await waitFor(() =>
      expect(setShortcutMock).toHaveBeenCalledExactlyOnceWith('Alt+Space'),
    )
    expect(screen.queryByRole('button', { name: 'Reset Shortcut' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Shortcut' })).toHaveFocus()
  })

  test('degrades gracefully when an old preload exposes liveEditor but not the settings getters', async () => {
    // Arrange: an OUTDATED desktop app exposes the `liveEditor` namespace
    // but predates the getOpacity/getShortcut settings getters that
    // the load effect's Promise.all calls.
    installElectronAPI({ liveEditor: {} })

    // Act + Assert: mounting must NOT throw a synchronous TypeError from the
    // Promise.all (which would bubble out of useEffect to Next.js global-error
    // and blank the whole page). A graceful update card must render instead.
    render(<LiveEditorSettings />)
    expect(
      await screen.findByText(/Update CoreLive to the latest version/i),
    ).toBeInTheDocument()
  })

  test('shows a desktop-only message when the LiveEditor bridge is absent', async () => {
    // Arrange: a web renderer has no settingsAPI at all.
    installElectronAPI(undefined)

    // Act
    render(<LiveEditorSettings />)

    // Assert: the fallback copy renders and no toggles are offered.
    expect(
      await screen.findByText(
        'LiveEditor Note is only available in the desktop application.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  test('shows a loading state until the saved LiveEditor settings arrive', async () => {
    // Arrange: getOpacity never resolves, so the load Promise.all keeps the
    // card in its loading state (both getters exist, so the guards pass).
    getOpacityMock.mockReturnValue(new Promise<number>(() => {}))
    getShortcutMock.mockResolvedValue('CommandOrControl+Shift+B')
    installElectronAPI({
      liveEditor: {
        getOpacity: getOpacityMock,
        setOpacity: setOpacityMock,
        getShortcut: getShortcutMock,
        setShortcut: setShortcutMock,
      },
      config: {
        open: openConfigMock,
      },
    })

    // Act
    render(<LiveEditorSettings />)

    // Assert: the loading copy shows and no toggles have rendered yet.
    expect(
      await screen.findByText('Loading LiveEditor settings…'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  test('offers shortcut and config controls without a window toggle', async () => {
    // Arrange: a current preload that can load the ready card.
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: 'Alt+Space',
    })
    render(<LiveEditorSettings />)

    // Act: wait until the card has left its loading state.
    const openConfig = await screen.findByRole('button', {
      name: 'Open config.json',
    })

    // Assert: config and shortcut controls stay; the window toggle is gone.
    expect(openConfig).toBeVisible()
    expect(screen.getByLabelText('Shortcut')).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Toggle LiveEditor window' }),
    ).not.toBeInTheDocument()
  })

  test('opens config.json via the main-process config bridge when the button is clicked', async () => {
    // Arrange
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: 'Alt+Space',
    })
    render(<LiveEditorSettings />)
    const openButton = await screen.findByRole('button', {
      name: 'Open config.json',
    })

    // Act
    fireEvent.click(openButton)

    // Assert
    expect(openConfigMock).toHaveBeenCalledTimes(1)
  })

  test('keeps a config failure beside its button when another settings control succeeds', async () => {
    // Arrange
    installLiveEditorBridge({
      opacity: 0.7,
      shortcut: 'Alt+Space',
    })
    openConfigMock.mockResolvedValueOnce(false)
    renderSplitSettings()
    const openButton = await screen.findByRole('button', {
      name: 'Open config.json',
    })

    // Act
    fireEvent.click(openButton)

    // Assert
    const general = screen.getByRole('region', { name: 'General' })
    expect(await within(general).findByRole('alert')).toHaveTextContent(
      'There is no such file yet, and CoreLive could not write one. Make room on your disk, and try again.',
    )
    const box = screen.getByLabelText('Shortcut')
    fireEvent.click(box)
    fireEvent.keyDown(box, { code: 'Digit3', metaKey: true })
    expect(await within(general).findByRole('alert')).toBeVisible()
    expect(
      within(screen.getByRole('region', { name: 'LiveEditor' })).queryByRole(
        'alert',
      ),
    ).toBeNull()
    expect(
      within(
        screen.getByRole('region', { name: 'Shortcuts & sound' }),
      ).queryByRole('alert'),
    ).toBeNull()
  })

  test('shows an opacity load failure beside opacity while preserving loaded shortcuts', async () => {
    // Arrange
    installLiveEditorBridge({ opacity: 0.7, shortcut: 'Alt+Space' })
    getOpacityMock.mockRejectedValueOnce(new Error('Opacity unavailable'))

    // Act
    renderSplitSettings()

    // Assert
    const liveEditor = await screen.findByRole('region', { name: 'LiveEditor' })
    expect(await within(liveEditor).findByRole('alert')).toHaveTextContent(
      'Could not read the opacity. Close Settings and open it again.',
    )
    expect(screen.getByLabelText('Shortcut')).toHaveTextContent('⌥ space')
    expect(
      within(
        screen.getByRole('region', { name: 'Shortcuts & sound' }),
      ).queryByRole('alert'),
    ).toBeNull()
  })

  test('shows the opacity saved elsewhere when the Settings window regains focus', async () => {
    // Arrange: opacity loads at 70%, then another surface saves 40%.
    installLiveEditorBridge({ opacity: 0.7, shortcut: 'Alt+Space' })
    render(<LiveEditorSettings />)
    expect(await screen.findByText('70%')).toBeVisible()
    getOpacityMock.mockResolvedValue(0.4)

    // Act
    fireEvent.focus(window)

    // Assert
    expect(await screen.findByText('40%')).toBeVisible()
  })

  test('keeps the chosen opacity when focus returns while its save is still in flight', async () => {
    // Arrange: the opacity save hangs while the disk still holds 70%.
    installLiveEditorBridge({ opacity: 0.7, shortcut: 'Alt+Space' })
    let finishSave: (applied: number) => void = () => {}
    setOpacityMock.mockImplementation(
      async () =>
        new Promise<number>((resolve) => {
          finishSave = resolve
        }),
    )
    render(<LiveEditorSettings />)
    const slider = await screen.findByRole('slider', {
      name: 'LiveEditor window opacity',
    })
    slider.focus()
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    fireEvent.keyUp(slider, { key: 'ArrowLeft' })
    await waitFor(() => expect(setOpacityMock).toHaveBeenCalledTimes(1))

    // Act
    fireEvent.focus(window)
    await waitFor(() => expect(getOpacityMock).toHaveBeenCalledTimes(2))

    // Assert
    expect(screen.queryByText('70%')).toBeNull()
    finishSave(0.65)
    expect(await screen.findByText('65%')).toBeVisible()
  })

  // Value: protects=the thumb under the pointer; fails_when=a save in LiveEditor beside Settings takes the slider back while somebody drags it; no_claim=the drag of a real pointer.
  test('keeps the opacity that is being chosen when something else is saved meanwhile', async () => {
    // Arrange
    installLiveEditorBridge({ opacity: 0.7, shortcut: 'Alt+Space' })
    render(<LiveEditorSettings />)
    const slider = await screen.findByRole('slider', {
      name: 'LiveEditor window opacity',
    })
    const track = slider.closest<HTMLElement>('[data-slot="slider"]')!
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 10),
    )
    track.setPointerCapture = vi.fn()
    // The button of the mouse is held, so nothing is saved yet.
    fireEvent.pointerDown(track, { clientX: 50, pointerId: 1 })
    await waitFor(() =>
      expect(slider).not.toHaveAttribute('aria-valuenow', '0.7'),
    )
    const chosen = slider.getAttribute('aria-valuenow')
    expect(setOpacityMock).not.toHaveBeenCalled()

    // Act
    fireEvent.focus(window)
    await waitFor(() => expect(getOpacityMock).toHaveBeenCalledTimes(2))

    // Assert
    expect(slider).toHaveAttribute('aria-valuenow', chosen)
  })

  test('a successful native preferences re-read on window focus clears load errors while retaining an unrelated config failure', async () => {
    // Arrange: both preference reads fail before a separate config action fails.
    installLiveEditorBridge({ opacity: 0.7, shortcut: 'Alt+Space' })
    getOpacityMock.mockRejectedValueOnce(new Error('Opacity unavailable'))
    getShortcutMock.mockRejectedValueOnce(new Error('Shortcuts unavailable'))
    openConfigMock.mockResolvedValueOnce(false)
    renderSplitSettings()
    expect(
      await screen.findByText(
        'Could not read the opacity. Close Settings and open it again.',
      ),
    ).toBeVisible()
    expect(
      await screen.findByText(
        'Could not read the shortcuts. Close Settings and open it again.',
      ),
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Open config.json' }))
    expect(
      await screen.findByText(
        'There is no such file yet, and CoreLive could not write one. Make room on your disk, and try again.',
      ),
    ).toBeVisible()

    // Act: the Settings window regains focus and the native reads now succeed.
    fireEvent.focus(window)

    // Assert: only the successfully reloaded sources lose their error messages.
    await waitFor(() => {
      expect(
        screen.queryByText(
          'Could not read the opacity. Close Settings and open it again.',
        ),
      ).toBeNull()
      expect(
        screen.queryByText(
          'Could not read the shortcuts. Close Settings and open it again.',
        ),
      ).toBeNull()
    })
    expect(screen.getByText('70%')).toBeVisible()
    expect(screen.getByLabelText('Shortcut')).toHaveTextContent('⌥ space')
    expect(
      screen.getByText(
        'There is no such file yet, and CoreLive could not write one. Make room on your disk, and try again.',
      ),
    ).toBeVisible()
    expect(getOpacityMock).toHaveBeenCalledTimes(2)
    expect(getShortcutMock).toHaveBeenCalledTimes(2)
  })
})
