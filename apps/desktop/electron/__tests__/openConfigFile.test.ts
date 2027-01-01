/**
 * @fileoverview What "Open config.json" does with the file.
 *
 * Value: protects=a person who wants to see or change the file; fails_when=the press does nothing because no app opens
 * such files; no_claim=that the file is there, which ConfigManager.provide-file.test.ts covers.
 */
import { shell } from 'electron'
import { beforeEach, expect, test, vi } from 'vitest'

import { openConfigFile } from '../utils/openConfigFile'

vi.mock('electron', () => ({
  shell: { openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() },
}))
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const FILE = '/Users/me/Library/Application Support/CoreLive/config.json'

beforeEach(() => {
  vi.clearAllMocks()
})

test('the file opens in its app, and the Finder stays away', async () => {
  // Act
  await openConfigFile(FILE)

  // Assert
  expect(shell.openPath).toHaveBeenCalledExactlyOnceWith(FILE)
  expect(shell.showItemInFolder).not.toHaveBeenCalled()
})

test('without an app for such files, the Finder shows the file', async () => {
  // Arrange
  vi.mocked(shell.openPath).mockResolvedValueOnce('No application knows it')

  // Act
  await openConfigFile(FILE)

  // Assert
  expect(shell.showItemInFolder).toHaveBeenCalledExactlyOnceWith(FILE)
})
