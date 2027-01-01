// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING,
  LIVE_EDITOR_PIN_SETTING,
  PanelToggle,
} from './PanelToggle'

/** The LiveEditor panel methods the descriptors under test read + write. */
type LiveEditorPinBridge = {
  getLiveEditorHideOnAppSwitch: () => Promise<boolean>
  setLiveEditorHideOnAppSwitch: (value: boolean) => Promise<boolean>
  getLiveEditorAlwaysOnTop: () => Promise<boolean>
  setLiveEditorAlwaysOnTop: (value: boolean) => Promise<boolean>
}

/**
 * Installs `window.settingsAPI` for a test. `undefined` simulates a web renderer
 * (no bridge); a partial panels bridge simulates an outdated preload.
 *
 * @param api - The fake settingsAPI value, or undefined for a web renderer.
 * @returns Nothing; mutates the happy-dom window object.
 * @example
 * installElectronAPI({ floatingPanels: {} })
 */
function installElectronAPI(
  api: { floatingPanels?: Partial<LiveEditorPinBridge> } | undefined,
): void {
  Object.defineProperty(window, 'settingsAPI', {
    configurable: true,
    writable: true,
    value: api,
  })
}

describe('PanelToggle', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  test('reflects the saved pin value once the bridge responds', async () => {
    // Arrange: the saved value pins LiveEditor (overriding the descriptor's
    // default-off), proving the row shows the loaded value.
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(true),
        setLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(true),
      },
    })

    // Act
    render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )

    // Assert: the switch settles to the saved (on) value, not the default-off.
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: 'Keep on top' })).toBeChecked()
    })
  })

  test('turning on "Hide when switching apps" saves it, and the pin keeps its own value', async () => {
    // Arrange
    const setHide = vi.fn().mockResolvedValue(true)
    const setPin = vi.fn()
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(true),
        setLiveEditorAlwaysOnTop: setPin,
        getLiveEditorHideOnAppSwitch: vi.fn().mockResolvedValue(false),
        setLiveEditorHideOnAppSwitch: setHide,
      },
    })
    const user = userEvent.setup()
    render(
      <PanelToggle
        id="hide-when-switching-apps"
        setting={LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING}
        label="Hide when switching apps"
      />,
    )
    const hideSwitch = await screen.findByRole('switch', {
      name: 'Hide when switching apps',
    })
    await waitFor(() => expect(hideSwitch).toBeEnabled())
    expect(hideSwitch).not.toBeChecked()

    // Act
    await user.click(hideSwitch)

    // Assert
    await waitFor(() => expect(hideSwitch).toBeChecked())
    expect(setHide).toHaveBeenCalledExactlyOnceWith(true)
    expect(setPin).not.toHaveBeenCalled()
  })

  test('an app version without the hide methods leaves the row out', () => {
    // Arrange
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(true),
        setLiveEditorAlwaysOnTop: vi.fn(),
      },
    })

    // Act
    render(
      <PanelToggle
        id="hide-when-switching-apps"
        setting={LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING}
        label="Hide when switching apps"
      />,
    )

    // Assert
    expect(screen.queryByRole('switch')).toBeNull()
  })

  test('persists the pin to the main process when toggled off', async () => {
    // Arrange: saved on; the user will unpin it.
    const setPin = vi.fn().mockResolvedValue(false)
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(true),
        setLiveEditorAlwaysOnTop: setPin,
      },
    })
    const user = userEvent.setup()
    render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )
    const pinSwitch = await screen.findByRole('switch', { name: 'Keep on top' })
    await waitFor(() => expect(pinSwitch).toBeChecked())

    // Act: unpin it.
    await user.click(pinSwitch)

    // Assert: the new value is persisted and reflected on the switch.
    expect(setPin).toHaveBeenCalledWith(false)
    await waitFor(() => expect(pinSwitch).not.toBeChecked())
  })

  test('rolls the pin back when the main process fails to persist it', async () => {
    // Arrange: saved on; unpinning will reject in the main process.
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(true),
        setLiveEditorAlwaysOnTop: vi
          .fn()
          .mockRejectedValue(new Error('main process unavailable')),
      },
    })
    const user = userEvent.setup()
    render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )
    const pinSwitch = await screen.findByRole('switch', { name: 'Keep on top' })
    await waitFor(() => expect(pinSwitch).toBeChecked())

    // Act: try to unpin it; persistence rejects.
    await user.click(pinSwitch)

    // Assert: the optimistic off-state reverts and an error surfaces.
    await waitFor(() => expect(pinSwitch).toBeChecked())
    expect(
      screen.getByText('Could not change this setting. Please try again.'),
    ).toBeInTheDocument()
  })

  // Value: protects=noticing a save that failed; fails_when=the reason stands below the window's edge or is not announced, or a later render scrolls back to it; no_claim=real scrolling, which was measured in a browser because happy-dom has no layout.
  test('a failed save is announced and brought into view', async () => {
    // Arrange
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(true),
        setLiveEditorAlwaysOnTop: vi
          .fn()
          .mockRejectedValue(new Error('main process unavailable')),
      },
    })
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
    const user = userEvent.setup()
    const { rerender } = render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )
    const pinSwitch = await screen.findByRole('switch', { name: 'Keep on top' })
    await waitFor(() => expect(pinSwitch).toBeChecked())

    // Act — the page renders again later, for another reason.
    await user.click(pinSwitch)

    // Assert
    const reason = await screen.findByRole('alert')
    expect(reason).toHaveTextContent(
      'Could not change this setting. Please try again.',
    )
    rerender(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
        description="Pin LiveEditor above your other windows."
      />,
    )
    expect(scrollIntoView.mock.contexts).toEqual([reason])
  })

  test('shows the pin saved elsewhere when the Settings window regains focus', async () => {
    // Arrange: the pin loads on, then another surface turns it off.
    const getPin = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: getPin,
        setLiveEditorAlwaysOnTop: vi.fn().mockResolvedValue(false),
      },
    })
    render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )
    const pinSwitch = await screen.findByRole('switch', { name: 'Keep on top' })
    await waitFor(() => expect(pinSwitch).toBeChecked())

    // Act
    fireEvent.focus(window)

    // Assert
    await waitFor(() => expect(pinSwitch).not.toBeChecked())
  })

  test('keeps the optimistic pin while its own save is still in flight when the window regains focus', async () => {
    // Arrange: the save hangs, and the saved (old) value is still on disk.
    let finishSave: (applied: boolean) => void = () => {}
    const getPin = vi.fn().mockResolvedValue(true)
    installElectronAPI({
      floatingPanels: {
        getLiveEditorAlwaysOnTop: getPin,
        setLiveEditorAlwaysOnTop: vi.fn(
          async () =>
            new Promise<boolean>((resolve) => {
              finishSave = resolve
            }),
        ),
      },
    })
    const user = userEvent.setup()
    render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )
    const pinSwitch = await screen.findByRole('switch', { name: 'Keep on top' })
    await waitFor(() => expect(pinSwitch).toBeChecked())
    await user.click(pinSwitch)

    // Act
    fireEvent.focus(window)
    await waitFor(() => expect(getPin).toHaveBeenCalledTimes(2))

    // Assert
    expect(pinSwitch).not.toBeChecked()
    finishSave(false)
    await waitFor(() => expect(pinSwitch).toBeEnabled())
  })

  test('renders nothing when the preload lacks this setting’s methods', () => {
    // Arrange: an outdated preload exposes the panels bridge but not the pin pair.
    installElectronAPI({ floatingPanels: {} })

    // Act
    render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )

    // Assert: no dead control — the row hides itself (available is computed
    // synchronously from the client mount snapshot, so this is stable).
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  test('renders nothing on web where there is no settingsAPI', () => {
    // Arrange: a web renderer has no bridge at all.
    installElectronAPI(undefined)

    // Act
    render(
      <PanelToggle
        id="keep-on-top"
        setting={LIVE_EDITOR_PIN_SETTING}
        label="Keep on top"
      />,
    )

    // Assert: nothing renders off-Electron.
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })
})
