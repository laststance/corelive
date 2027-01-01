/**
 * @fileoverview Edit ▸ Undo and Edit ▸ Redo.
 *
 * Value: protects=a menu item and its key do the same; fails_when=a click undoes letters although ⌘Z would open
 * the finished line, or one press does both; no_claim=macOS itself: which key reaches the menu, and the dialogs.
 */
import { beforeEach, expect, test, vi } from 'vitest'

const { sendActionToFirstResponder } = vi.hoisted(() => ({
  sendActionToFirstResponder: vi.fn(),
}))
vi.mock('electron', () => ({
  app: { getName: () => 'CoreLive' },
  BrowserWindow: {},
  dialog: {},
  Menu: { sendActionToFirstResponder },
  shell: {},
}))
vi.mock('../logger', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const { MenuManager } = await import('../MenuManager')

beforeEach(() => {
  sendActionToFirstResponder.mockClear()
})

/** Chooses Undo or Redo while LiveEditor or another window has the focus.
 * @param isLeft - Whether the page of LiveEditor leaves the key to its field.
 * @example const { webContents } = await choose('Undo', { isLeft: true })
 */
async function choose(
  label: 'Undo' | 'Redo',
  {
    isLeft = true,
    hasFocus = true,
    event = { triggeredByAccelerator: false, metaKey: false },
  } = {},
) {
  const webContents = {
    executeJavaScript: vi.fn(async (_script: string) => isLeft),
    undo: vi.fn(),
    redo: vi.fn(),
  }
  const editor = { webContents }
  const menu = new MenuManager()
  Object.assign(menu, { windowManager: { getLiveEditorWindow: () => editor } })
  const { submenu } = menu.createEditMenu()
  const item = Array.isArray(submenu)
    ? submenu.find((entry) => entry.label === label)
    : undefined
  // Electron calls it without waiting, but the test has to see what it did.
  await Promise.resolve(
    item?.click?.({} as never, (hasFocus ? editor : undefined) as never, event),
  )
  return { webContents }
}

test.each(['Undo', 'Redo'] as const)(
  'a click on %s asks LiveEditor first, and its field keeps its letters when LiveEditor had an answer',
  async (label) => {
    // Act
    const { webContents } = await choose(label, { isLeft: false })

    // Assert
    expect(webContents.executeJavaScript).toHaveBeenCalledOnce()
    expect(webContents.undo).not.toHaveBeenCalled()
    expect(webContents.redo).not.toHaveBeenCalled()
    expect(sendActionToFirstResponder).not.toHaveBeenCalled()
  },
)

test('a click on Undo takes back letters, once, when LiveEditor has no line to open', async () => {
  // Act
  const { webContents } = await choose('Undo', { isLeft: true })

  // Assert
  expect(webContents.undo).toHaveBeenCalledOnce()
  expect(sendActionToFirstResponder).not.toHaveBeenCalled()
})

test('a pressed key that LiveEditor left goes to the field at once and does not ask again', async () => {
  // Act
  const { webContents } = await choose('Redo', {
    event: { triggeredByAccelerator: true, metaKey: true },
  })

  // Assert
  expect(webContents.executeJavaScript).not.toHaveBeenCalled()
  expect(sendActionToFirstResponder).toHaveBeenCalledExactlyOnceWith('redo:')
})

test('in Settings and in a dialog of macOS, Undo stays the undo of the field', async () => {
  // Act
  const { webContents } = await choose('Undo', { hasFocus: false })

  // Assert
  expect(webContents.executeJavaScript).not.toHaveBeenCalled()
  expect(sendActionToFirstResponder).toHaveBeenCalledExactlyOnceWith('undo:')
})
