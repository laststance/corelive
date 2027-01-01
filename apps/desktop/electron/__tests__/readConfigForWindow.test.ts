import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const userData = vi.hoisted(() => ({ directory: '' }))
vi.mock('electron', () => ({ app: { getPath: () => userData.directory } }))
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { ConfigManager } from '../ConfigManager'
import { readConfigForWindow } from '../ipc/ipc-schemas'

beforeEach(() => {
  userData.directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'corelive-window-config-'),
  )
})

afterEach(() => {
  fs.rmSync(userData.directory, { recursive: true, force: true })
})

// Value: protects=notes that somebody wrote before the offline workspace; fails_when=a window gets them from config.json, by their own path or inside the section; no_claim=which windows may ask at all, see preload-settings.test.ts.
test('a window gets the settings of LiveEditor, and never the old notes beside them', () => {
  // Arrange
  fs.writeFileSync(
    path.join(userData.directory, 'config.json'),
    JSON.stringify({
      liveEditor: { opacity: 0.8, notes: { '1': 'A private note' } },
    }),
  )
  const config = new ConfigManager()

  // Act
  const section = readConfigForWindow(config, 'liveEditor')

  // Assert
  expect(section).toMatchObject({ opacity: 0.8 })
  expect(JSON.stringify(section)).not.toContain('private')
  for (const notes of ['liveEditor.notes', 'liveEditor.notes.1'])
    expect(() => readConfigForWindow(config, notes)).toThrow()
  // The file itself keeps them.
  expect(config.get('liveEditor.notes')).toEqual({ '1': 'A private note' })
})

test('a window gets its default for a setting that does not exist', () => {
  // Arrange
  const config = new ConfigManager()

  // Act and assert
  expect(readConfigForWindow(config, 'behavior.hideAppIcon', true)).toBe(false)
  expect(readConfigForWindow(config, 'behavior.unknown', 'x')).toBe('x')
  expect(readConfigForWindow(config, 'liveEditor.opacity')).toBe(1)
})
