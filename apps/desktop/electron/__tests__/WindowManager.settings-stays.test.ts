/**
 * @fileoverview Settings stays until somebody closes it.
 *
 * Value: protects=the help, a page or a file that Settings opens does not take away the setting that it explains, and a
 * switch in Settings does not close the window; fails_when=Settings goes away with another app, covers that app, is
 * covered by LiveEditor, covers the sign-in page or a question, or turning Show in Dock off moves the keyboard;
 * no_claim=that macOS orders the windows like the stand-in, which the check with a real pointer in a virtual machine
 * covers (Issue #437).
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import {
  clearMac,
  click,
  clickOtherApp,
  comeBack,
  find,
  mac,
  settle,
  StandInWindow,
} from '../macTestkit'
import { startCoreLive, writeInLiveEditor } from '../startCoreLiveTestkit'
import type { WindowManager } from '../WindowManager'

vi.mock('electron', async () => (await import('../macTestkit')).electronOfMac)
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

/** The person opens Settings beside the note that they write. */
async function openBoth(saved: Record<string, unknown> = {}): Promise<{
  windows: WindowManager
  liveEditor: StandInWindow
  settings: StandInWindow
}> {
  const windows = startCoreLive(saved)
  const liveEditor = writeInLiveEditor(windows)
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()
  await settle()
  return { windows, liveEditor, settings }
}

beforeEach(() => {
  clearMac()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

test('Settings stays behind another app, and stands above LiveEditor again when the person comes back', async () => {
  // Arrange
  const { liveEditor, settings } = await openBoth()

  // Act
  clickOtherApp()
  vi.advanceTimersByTime(1000)

  // Assert
  expect(settings.isVisible()).toBe(true)
  expect(settings.floats).toBe(false)

  // Act
  click(liveEditor)

  // Assert
  expect(mac.order).toEqual([settings, liveEditor])
  expect(liveEditor.isFocused()).toBe(true)
})

test('LiveEditor with "Keep on top" does not cover Settings when the person clicks it', async () => {
  // Arrange
  const { liveEditor, settings } = await openBoth({
    'liveEditor.alwaysOnTop': true,
  })

  // Act
  click(liveEditor)

  // Assert
  expect(mac.order).toEqual([settings, liveEditor])
  expect(liveEditor.floats).toBe(true)
})

test('the sign-in page stands above Settings, which is there with Account when the page closes', async () => {
  // Arrange
  const { windows, liveEditor, settings } = await openBoth({
    'liveEditor.alwaysOnTop': true,
  })

  // Act
  windows.showLoginWindow()
  const signIn = find('/login-shell')
  const during = mac.order
  signIn.close()

  // Assert
  expect(during).toEqual([signIn, settings, liveEditor])
  expect(mac.order).toEqual([settings, liveEditor])
})

test('a question in LiveEditor is not covered by Settings, which is there again after the answer', async () => {
  // Arrange
  const { liveEditor, settings } = await openBoth()

  // Act
  liveEditor.emit('sheet-begin')
  const during = mac.order
  liveEditor.emit('sheet-end')

  // Assert
  expect(during).toEqual([liveEditor, settings])
  expect(mac.order).toEqual([settings, liveEditor])
})

test('turning Show in Dock off leaves the keyboard in Settings', async () => {
  // Arrange
  const { windows, liveEditor, settings } = await openBoth()

  // Act: macOS makes another app active a moment after the icon is gone
  windows.keepKeyboardWithoutDockIcon(false)
  clickOtherApp()
  await settle()

  // Assert
  expect(settings.isFocused()).toBe(true)
  expect(mac.order).toEqual([settings, liveEditor])
})

test('turning Show in Dock off does not put LiveEditor behind the browser', async () => {
  // Arrange: macOS brings up a window that fills the screen with the other app
  const { windows, liveEditor, settings } = await openBoth()
  const browser = new StandInWindow({})
  mac.stack = [browser, ...mac.stack]

  // Act
  windows.keepKeyboardWithoutDockIcon(false)
  clickOtherApp()
  await settle()

  // Assert
  expect(mac.order).toEqual([settings, liveEditor, browser])
})

test('a click on another app after Show in Dock went off leads there', async () => {
  // Arrange
  const { windows, settings } = await openBoth()
  windows.keepKeyboardWithoutDockIcon(false)
  clickOtherApp()
  await settle()

  // Act
  clickOtherApp()

  // Assert
  expect(mac.isCoreLiveInFront).toBe(false)
  expect(settings.isVisible()).toBe(true)
})

test('a click on another app leads there when macOS left the keyboard alone after Show in Dock went off', async () => {
  // Arrange
  const { windows } = await openBoth()
  windows.keepKeyboardWithoutDockIcon(false)
  vi.advanceTimersByTime(250)

  // Act
  clickOtherApp()

  // Assert
  expect(mac.isCoreLiveInFront).toBe(false)
})

test('a click on another app leads there when the Dock icon was gone already', async () => {
  // Arrange: an agent asks a second time, so macOS takes nothing away
  const { windows } = await openBoth()
  windows.keepKeyboardWithoutDockIcon(true)

  // Act
  clickOtherApp()

  // Assert
  expect(mac.isCoreLiveInFront).toBe(false)
})

test('Settings that is closed right after Show in Dock went off stays closed', async () => {
  // Arrange
  const { windows, settings } = await openBoth()
  windows.keepKeyboardWithoutDockIcon(false)
  settings.hide()

  // Act
  clickOtherApp()
  await settle()

  // Assert
  expect(settings.isVisible()).toBe(false)
})

test('hiding the Dock icon while another app is in front does not bring CoreLive there', async () => {
  // Arrange
  const { windows } = await openBoth()
  clickOtherApp()

  // Act
  windows.keepKeyboardWithoutDockIcon(false)
  clickOtherApp()

  // Assert
  expect(mac.isCoreLiveInFront).toBe(false)
})

test('with "Hide when switching apps" LiveEditor comes back beneath Settings, which keeps the keyboard', async () => {
  // Arrange
  const { liveEditor, settings } = await openBoth({
    'liveEditor.hideOnAppSwitch': true,
  })
  clickOtherApp()
  await vi.waitFor(() => expect(liveEditor.isVisible()).toBe(false))
  const staysOpen = settings.isVisible()

  // Act
  comeBack()

  // Assert
  expect(staysOpen).toBe(true)
  expect(mac.order).toEqual([settings, liveEditor])
  expect(settings.isFocused()).toBe(true)
})

test('with "Hide when switching apps" somebody who wrote in LiveEditor writes on there, also with Settings open', async () => {
  // Arrange
  const { liveEditor, settings } = await openBoth({
    'liveEditor.hideOnAppSwitch': true,
  })
  click(liveEditor)
  clickOtherApp()
  await vi.waitFor(() => expect(liveEditor.isVisible()).toBe(false))

  // Act
  comeBack()

  // Assert
  expect(liveEditor.isFocused()).toBe(true)
  expect(mac.order).toEqual([settings, liveEditor])
})

test('Settings that is opened from another app keeps the keyboard when LiveEditor comes back with it', async () => {
  // Arrange: LiveEditor went away with the switch to the other app
  const { windows, liveEditor, settings } = await openBoth({
    'liveEditor.hideOnAppSwitch': true,
  })
  settings.hide()
  click(liveEditor)
  clickOtherApp()
  await vi.waitFor(() => expect(liveEditor.isVisible()).toBe(false))

  // Act
  windows.openSettings()
  await settle()

  // Assert
  expect(mac.order).toEqual([settings, liveEditor])
  expect(settings.isFocused()).toBe(true)
})
