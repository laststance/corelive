/**
 * @fileoverview What an AI agent opens stays behind, and the person who writes keeps the keyboard.
 *
 * Value: protects=somebody writes, and no letter goes into a window that an agent opened; fails_when=such a window takes
 * the focus, stands in front, floats, asks in a dialog, closes the sign-in, or a way of the person no longer comes to
 * the front; no_claim=that macOS orders the windows like the stand-in below, which the check with real keys in a
 * virtual machine covers (Issue #405).
 */
import { beforeEach, expect, test, vi } from 'vitest'

import {
  clearMac,
  click,
  clickOtherApp,
  comeBack,
  dialogs,
  find,
  mac,
  settle,
  type StandInWindow,
} from '../macTestkit'
import { startCoreLive, writeInLiveEditor } from '../startCoreLiveTestkit'

vi.mock('electron', async () => (await import('../macTestkit')).electronOfMac)
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

/** The person clicks a window of CoreLive, and stays there. */
async function visit(window: StandInWindow): Promise<void> {
  click(window)
  await new Promise((resolve) => {
    setTimeout(resolve, 150)
  })
}

beforeEach(clearMac)

test('somebody who writes in LiveEditor keeps the keyboard when an agent opens Settings', () => {
  // Arrange
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)

  // Act
  const answer = windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Assert
  expect(answer).toBe('opening')
  expect(mac.order).toEqual([liveEditor, settings])
  expect(liveEditor.isFocused()).toBe(true)
  // A floating window would stand above LiveEditor and every other app.
  expect(settings.floats).toBe(false)
})

test('somebody who writes in another app keeps the keyboard when an agent opens LiveEditor with "Keep on top"', () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })

  // Act
  const answer = windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(answer).toBe('opening')
  expect(liveEditor.isVisible()).toBe(true)
  expect(mac.isCoreLiveInFront).toBe(false)
  expect(liveEditor.floats).toBe(false)
})

test('a window that an agent opened floats again once the person clicks it', async () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  await visit(liveEditor)
  await visit(settings)

  // Assert
  expect(liveEditor.floats).toBe(true)
  expect(settings.floats).toBe(true)
})

test('Settings of an agent does not rise over the note when macOS gives it the keyboard only for an instant', async () => {
  // Arrange: the person comes back to CoreLive, and macOS tries its windows
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  settings.focus()
  await visit(liveEditor)

  // Assert
  expect(settings.floats).toBe(false)
  expect(settings.isVisible()).toBe(true)
})

test('LiveEditor without "Keep on top" does not float after the person clicks it', async () => {
  // Arrange
  const windows = startCoreLive()
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Act
  await visit(liveEditor)

  // Assert
  expect(liveEditor.floats).toBe(false)
})

test('an open LiveEditor and an open Settings stay as they are when an agent asks for them', () => {
  // Arrange
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()
  // It leads the editor back to its note, away from Your Year.
  const noteIsOpened = vi.fn()
  windows.setOnEditorShown(noteIsOpened)

  // Act
  const answers = [windows.openLiveEditorBehind(), windows.openSettingsBehind()]

  // Assert
  expect(answers).toEqual(['already-open', 'already-open'])
  expect(mac.order).toEqual([settings, liveEditor])
  expect(settings.isFocused()).toBe(true)
  expect(settings.floats).toBe(true)
  expect(noteIsOpened).not.toHaveBeenCalled()
})

test('the shortcut brings LiveEditor to the front while it still loads for an agent', () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  windows.openLiveEditorBehind()
  const playSound = vi.fn()

  // Act
  const isOpening = windows.toggleLiveEditor(playSound)
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(isOpening).toBe(true)
  expect(liveEditor.isFocused()).toBe(true)
  expect(liveEditor.floats).toBe(true)
  expect(playSound).toHaveBeenCalledOnce()
})

test('an agent cannot send LiveEditor behind while it loads for the person', () => {
  // Arrange
  const windows = startCoreLive()
  windows.showLiveEditor()
  const liveEditor = find('index.html')

  // Act
  const answer = windows.openLiveEditorBehind()
  liveEditor.finishLoading()

  // Assert: it does not open behind, so the agent must not say so
  expect(answer).toBe('already-open')
  expect(liveEditor.isFocused()).toBe(true)
})

test('Settings that still loads is not shown empty when an agent asks a second time', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettingsBehind()

  // Act
  const answer = windows.openSettingsBehind()

  // Assert
  expect(answer).toBe('opening')
  expect(find('settings.html').isVisible()).toBe(false)
})

test('the menu brings Settings to the front while it still loads for an agent', async () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettingsBehind()
  const settings = find('settings.html')

  // Act
  windows.openSettings()
  settings.finishLoading()
  await settle()

  // Assert
  expect(settings.isFocused()).toBe(true)
  expect(settings.floats).toBe(true)
})

test('Settings that an agent opened once more stays behind, with the page it had', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()
  settings.hide()
  const liveEditor = writeInLiveEditor(windows)

  // Act
  const answer = windows.openSettingsBehind()

  // Assert
  expect(answer).toBe('opened')
  expect(mac.windows).toHaveLength(2)
  expect(mac.order).toEqual([liveEditor, settings])
  expect(liveEditor.isFocused()).toBe(true)
  expect(settings.floats).toBe(false)
})

test('Settings that an agent opened is still there when the person leaves CoreLive, before and after a visit', async () => {
  // Arrange
  const windows = startCoreLive()
  writeInLiveEditor(windows)
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  clickOtherApp()
  const waits = settings.isVisible()
  await visit(settings)
  clickOtherApp()

  // Assert
  expect(waits).toBe(true)
  expect(settings.isVisible()).toBe(true)
  // A floating window would stand above the other app.
  expect(settings.floats).toBe(false)
})

test('LiveEditor that hid with an app switch comes back to the person, in front of Settings of an agent', () => {
  // Arrange: "Hide when switching apps" is on, and the person goes to another app
  const windows = startCoreLive({ 'liveEditor.hideOnAppSwitch': true })
  const liveEditor = writeInLiveEditor(windows)
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()
  clickOtherApp()

  // Act: they come back with Command+Tab while the draft is still being saved
  comeBack()

  // Assert
  expect(liveEditor.isFocused()).toBe(true)
  expect(settings.isVisible()).toBe(true)
})

test('a click on Settings of an agent leads there, also when LiveEditor comes back with it', async () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.hideOnAppSwitch': true })
  const liveEditor = writeInLiveEditor(windows)
  await settle()
  clickOtherApp()
  await vi.waitFor(() => expect(liveEditor.isVisible()).toBe(false))
  windows.openSettingsBehind()
  find('settings.html').finishLoading()

  // Act: macOS says first that CoreLive is in front, and then which window got the click
  click(find('settings.html'))

  // Assert
  expect(mac.order).toEqual([find('settings.html'), liveEditor])
  expect(find('settings.html').isFocused()).toBe(true)
})

test('an agent that asks for LiveEditor while it goes away keeps it on the screen', async () => {
  // Arrange: the writing is still being saved
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  let finishSaving = (_isSaved: boolean): void => undefined
  windows.setBeforeEditorHide(
    async () =>
      new Promise((resolve) => {
        finishSaving = resolve
      }),
  )
  const typingGoesOn = vi.fn()
  windows.setOnEditorShown(typingGoesOn)
  const hiding = windows.hideLiveEditor()

  // Act
  const answer = windows.openLiveEditorBehind()
  finishSaving(true)
  await hiding

  // Assert
  expect(answer).toBe('already-open')
  expect(liveEditor.isVisible()).toBe(true)
  expect(typingGoesOn).toHaveBeenCalledOnce()
})

test('a question that waits in LiveEditor is not covered by Settings of an agent', () => {
  // Arrange: a dialog in LiveEditor has the keyboard, so no window of CoreLive has the focus
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  liveEditor.emit('sheet-begin')
  mac.withKeyboard = null

  // Act
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Assert
  expect(mac.order).toEqual([liveEditor, settings])
})

test('LiveEditor with "Keep on top" does not cover the front app when an agent opens Settings of a hidden CoreLive', () => {
  // Arrange: the person wrote in LiveEditor, and then chose Hide CoreLive
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  const liveEditor = writeInLiveEditor(windows)
  clickOtherApp()
  mac.isCoreLiveHidden = true

  // Act
  windows.openSettingsBehind()
  find('settings.html').finishLoading()

  // Assert
  expect(liveEditor.isVisible()).toBe(true)
  expect(liveEditor.floats).toBe(false)
})

test('LiveEditor floats again when the person comes back to a CoreLive that was hidden, whatever they click', async () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  const liveEditor = writeInLiveEditor(windows)
  clickOtherApp()
  mac.isCoreLiveHidden = true
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  comeBack()
  const settingsFloatsEarly = settings.floats
  await visit(settings)

  // Assert
  expect(liveEditor.floats).toBe(true)
  expect(settingsFloatsEarly).toBe(false)
  expect(settings.floats).toBe(true)
})

test('"Keep on top" that an agent turns on does not lift LiveEditor over the front app before the person comes to it', async () => {
  // Arrange
  const saved: Record<string, unknown> = {}
  const windows = startCoreLive(saved)
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Act
  windows.setLiveEditorAlwaysOnTop(true)
  saved['liveEditor.alwaysOnTop'] = true
  const floatsEarly = liveEditor.floats
  await visit(liveEditor)

  // Assert
  expect(floatsEarly).toBe(false)
  expect(liveEditor.floats).toBe(true)
})

test('somebody who signs in keeps the sign-in window when an agent opens LiveEditor', () => {
  // Arrange
  const windows = startCoreLive()
  windows.showLoginWindow()
  const signIn = find('/login-shell')

  // Act
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(mac.order).toEqual([signIn, liveEditor])
  expect(signIn.isFocused()).toBe(true)
})

test('somebody who types in Settings keeps it when an agent opens the sign-in window', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  const answer = windows.openLoginWindowBehind()

  // Assert
  expect(answer).toBe('opened')
  expect(mac.order).toEqual([settings, find('/login-shell')])
  expect(settings.isFocused()).toBe(true)
})

test('Settings does not stand over the sign-in window once the person comes to it', async () => {
  // Arrange: Settings floats beside LiveEditor, in which the person writes
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()
  liveEditor.focus()
  windows.openLoginWindowBehind()
  const signIn = find('/login-shell')
  const isOpenBefore = settings.isVisible()

  // Act
  await visit(signIn)

  // Assert
  expect(isOpenBefore).toBe(true)
  expect(mac.order).toEqual([signIn, settings, liveEditor])
})

test('the sign-in window of an agent is still there when the person opens LiveEditor before they have seen it', () => {
  // Arrange
  const windows = startCoreLive()
  writeInLiveEditor(windows)
  clickOtherApp()
  windows.openLoginWindowBehind()
  const signIn = find('/login-shell')

  // Act
  windows.showLiveEditor()

  // Assert
  expect(mac.order).toEqual([find('index.html'), signIn])
  expect(find('index.html').isFocused()).toBe(true)
})

test('the own sign-in of the person still goes when they open LiveEditor', async () => {
  // Arrange
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  windows.openLoginWindowBehind()
  const signIn = find('/login-shell')
  await visit(signIn)

  // Act
  windows.showLiveEditor()

  // Assert
  expect(mac.order).toEqual([liveEditor])
})

test('Settings whose first page cannot load opens at the next request', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettingsBehind()
  find('settings.html').failLoading()

  // Act
  const answer = windows.openSettingsBehind()

  // Assert
  expect(answer).toBe('opened')
  expect(find('settings.html').isVisible()).toBe(true)
})

test('Settings whose page dies before it is drawn opens at the next request', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettingsBehind()
  const settings = find('settings.html')
  ;(settings as unknown as Electron.BrowserWindow).webContents.emit(
    'render-process-gone',
    {},
    { reason: 'crashed' },
  )

  // Act
  const answer = windows.openSettingsBehind()

  // Assert
  expect(answer).toBe('opened')
  expect(settings.isVisible()).toBe(true)
})

test('a sign-in window of an agent that finds a session leaves the keyboard to the person', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openLoginWindowBehind()
  const signIn = find('/login-shell')

  // Act
  windows.completeLogin(senderOf(signIn))
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(mac.order).toEqual([liveEditor])
  expect(mac.isCoreLiveInFront).toBe(false)
})

test('the next sign-in works after one that found LiveEditor already open behind', () => {
  // Arrange
  const windows = startCoreLive()
  writeInLiveEditor(windows)
  clickOtherApp()
  windows.openLoginWindowBehind()
  windows.completeLogin(senderOf(find('/login-shell')))
  expect(mac.isCoreLiveInFront).toBe(false)

  // Act
  windows.showLoginWindow()
  const signIn = find('/login-shell')
  windows.completeLogin(senderOf(signIn))

  // Assert
  expect(signIn.isVisible()).toBe(false)
  expect(find('index.html').isFocused()).toBe(true)
})

test('somebody who signed in themselves in the window of an agent sees LiveEditor in front', async () => {
  // Arrange
  const windows = startCoreLive()
  windows.openLoginWindowBehind()
  const signIn = find('/login-shell')
  await visit(signIn)

  // Act
  windows.completeLogin(senderOf(signIn))
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(liveEditor.isFocused()).toBe(true)
})

test('somebody types on after an agent wanted to quit and the writing could not be saved', () => {
  // Arrange: typing stops for the save, until LiveEditor hears that it is shown
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  const typingGoesOn = vi.fn()
  windows.setOnEditorShown(typingGoesOn)

  // Act
  windows.showUnsavedWritingBehind()

  // Assert
  expect(typingGoesOn).toHaveBeenCalledOnce()
  expect(liveEditor.isFocused()).toBe(true)
})

test('a window of an agent that cannot load asks nothing, and the person can still open it', async () => {
  // Arrange
  vi.useFakeTimers()
  const windows = startCoreLive()
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')

  // Act: the first load and its three repetitions fail
  for (let load = 0; load < 4; load++) {
    liveEditor.failLoading()
    await vi.advanceTimersByTimeAsync(3_000)
  }
  vi.useRealTimers()

  // Assert
  expect(dialogs).not.toHaveBeenCalled()
  expect(liveEditor.isVisible()).toBe(false)
  windows.showLiveEditor()
  liveEditor.finishLoading()
  expect(liveEditor.isFocused()).toBe(true)
})

test('the sign-in that a person opens stays when LiveEditor of an earlier sign-in of an agent is ready', () => {
  // Arrange: the sign-in of the agent found a session, and LiveEditor still loads
  const windows = startCoreLive()
  windows.openLoginWindowBehind()
  windows.completeLogin(senderOf(find('/login-shell')))
  windows.showLoginWindow()
  const signIn = find('/login-shell')

  // Act
  find('index.html').finishLoading()

  // Assert
  expect(signIn.isFocused()).toBe(true)
})

test('an empty LiveEditor whose page has died comes back behind, with a page, when an agent asks for it', () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  const liveEditor = writeInLiveEditor(windows)
  // The first time, the page comes back by itself. The second time within a minute, it does not.
  for (let death = 0; death < 2; death++)
    (liveEditor as unknown as Electron.BrowserWindow).webContents.emit(
      'render-process-gone',
      {},
      { reason: 'crashed' },
    )
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  const answer = windows.openLiveEditorBehind()
  liveEditor.finishLoading()

  // Assert
  expect(answer).toBe('opening')
  expect(mac.order).toEqual([settings, liveEditor])
  expect(settings.isFocused()).toBe(true)
})

// Value: protects=the keyboard of somebody who works in another app; fails_when=LiveEditor comes to the front or takes the keyboard because its page has died and is loaded again; no_claim=that the real page comes back, which was seen in the hidden app.
test('LiveEditor whose page has died gets a new page, and the app in front keeps the keyboard', async () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  const liveEditor = writeInLiveEditor(windows)
  clickOtherApp()
  const load = vi.spyOn(
    liveEditor as unknown as Electron.BrowserWindow,
    'loadURL',
  )

  // Act
  senderOf(liveEditor).emit('render-process-gone', {}, { reason: 'crashed' })
  liveEditor.finishLoading()
  await new Promise((resolve) => {
    setTimeout(resolve, 150)
  })

  // Assert
  expect(load).toHaveBeenCalledOnce()
  expect(liveEditor.isVisible()).toBe(true)
  expect(mac.isCoreLiveInFront).toBe(false)
  expect(mac.withKeyboard).toBeNull()
})

/** The page of a window, the way a message of it arrives in the main process. */
function senderOf(window: StandInWindow): Electron.WebContents {
  return (window as unknown as Electron.BrowserWindow).webContents
}
