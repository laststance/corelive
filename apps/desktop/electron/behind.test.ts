import { execFile } from 'node:child_process'

import { app, shell } from 'electron'
import { beforeEach, expect, test, vi } from 'vitest'

import { openBehind } from './behind'

vi.mock('electron', () => ({
  app: { getApplicationInfoForProtocol: vi.fn() },
  BrowserWindow: class {},
  shell: { openExternal: vi.fn(async () => undefined) },
}))
vi.mock('node:child_process', () => ({ execFile: vi.fn() }))

/** macOS answers which app is in front, as `lsappinfo` prints it.
 * @example putInFront('/Applications/Safari.app')
 */
function putInFront(path: string): void {
  vi.mocked(execFile).mockImplementation(((
    _program: string,
    [question]: string[],
    answer: (error: null, output: { stdout: string }) => void,
  ) =>
    answer(null, {
      stdout:
        question === 'front'
          ? 'ASN:0x0-0x45045:\n'
          : `"LSBundlePath"="${path}"\n`,
    })) as unknown as typeof execFile)
}

beforeEach(() => {
  vi.mocked(shell.openExternal).mockClear()
  vi.mocked(app.getApplicationInfoForProtocol).mockResolvedValue({
    name: 'Safari',
    path: '/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app',
    icon: {} as Electron.NativeImage,
  })
})

// Value: protects=somebody who writes while an agent opens a page; fails_when=the browser comes to the front; no_claim=
// that macOS keeps it behind, which the check with real keys covers (Issue #405).
test('a page that an agent opens does not bring the browser to the front', async () => {
  // Arrange
  putInFront('/System/Applications/TextEdit.app')

  // Act
  const opened = await openBehind('https://corelive.app/exp')

  // Assert
  expect(opened).toBe('opened')
  expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(
    'https://corelive.app/exp',
    { activate: false },
  )
})

// Value: protects=somebody who writes in a page; fails_when=a new tab takes the place of that page; no_claim=other browsers than the one that opens links.
test('a page that an agent opens does not cover the page that somebody writes in', async () => {
  // Arrange: Safari, under the other one of its two paths
  putInFront('/Applications/Safari.app')

  // Act
  const opened = await openBehind('https://corelive.app/exp')

  // Assert
  expect(opened).toBe('app-in-front')
  expect(shell.openExternal).not.toHaveBeenCalled()
})

// Value: protects=the tools that open a page; fails_when=they stop working because macOS does not name the app in front; no_claim=which app it was.
test('a page still opens when macOS does not say which app is in front', async () => {
  // Arrange
  vi.mocked(execFile).mockImplementation(((
    _program: string,
    _question: string[],
    answer: (error: Error) => void,
  ) => answer(new Error('gone'))) as unknown as typeof execFile)

  // Act
  const opened = await openBehind('https://corelive.app/exp')

  // Assert
  expect(opened).toBe('opened')
  expect(shell.openExternal).toHaveBeenCalledOnce()
})
