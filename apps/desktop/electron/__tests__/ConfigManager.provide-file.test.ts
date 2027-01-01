/**
 * @fileoverview "Open config.json" in a CoreLive in which nobody has changed a setting.
 *
 * Value: protects=a button that always opens its file; fails_when=a new CoreLive has no config.json, or the file that is
 * there is written over; no_claim=the app that opens it.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const userData = vi.hoisted(() => ({ folder: '' }))
vi.mock('electron', () => ({ app: { getPath: () => userData.folder } }))
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { ConfigManager } from '../ConfigManager'

beforeEach(() => {
  userData.folder = fs.mkdtempSync(path.join(os.tmpdir(), 'corelive-config-'))
})
afterEach(() => {
  fs.chmodSync(userData.folder, 0o700)
  fs.rmSync(userData.folder, { recursive: true, force: true })
})

test('a new CoreLive writes its settings before somebody opens the file', () => {
  // Arrange
  const config = new ConfigManager()
  const file = path.join(userData.folder, 'config.json')
  expect(fs.existsSync(file)).toBe(false)

  // Act
  const provided = config.provideFile()

  // Assert
  expect(provided).toBe(file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
    settingsPopover: { width: 740, height: 680 },
  })
})

test('a file that is there stays as it is', () => {
  // Arrange: somebody changed it by hand while CoreLive is open
  const file = path.join(userData.folder, 'config.json')
  const config = new ConfigManager()
  fs.writeFileSync(file, '{ "by": "hand" }')

  // Act
  config.provideFile()

  // Assert
  expect(fs.readFileSync(file, 'utf8')).toBe('{ "by": "hand" }')
})

test('there is no path when this Mac does not let CoreLive write the file', () => {
  // Arrange
  const config = new ConfigManager()
  fs.chmodSync(userData.folder, 0o500)

  // Act
  const provided = config.provideFile()

  // Assert
  expect(provided).toBeNull()
})
