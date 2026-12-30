import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test, vi } from 'vitest'

import { createChromeExtension } from './chromeExtension'

vi.mock('./logger', () => ({ log: { error: vi.fn() } }))

const homes: string[] = []

afterEach(async () => {
  for (const home of homes.splice(0))
    await rm(home, { recursive: true, force: true })
})

/** Creates the switch for an app at a path, in a home folder of its own. */
async function connect(app: string, isPackaged = true, home?: string) {
  const folder = home ?? (await mkdtemp(join(tmpdir(), 'corelive-chrome-')))
  homes.push(folder)
  const reveal = vi.fn()
  return {
    home: folder,
    reveal,
    file: join(
      folder,
      'Library/Application Support/Google/Chrome/NativeMessagingHosts/com.corelive.app.json',
    ),
    chrome: createChromeExtension({
      resources: `${app}/Contents/Resources`,
      home: folder,
      isPackaged,
      reveal,
    }),
  }
}

// Value: protects=the file Chrome reads; fails_when=its place, name, path or allowed extension is wrong; no_claim=that Chrome accepts it, which the run in Chromium covers.
test('turning it on names the helper of this app and only the CoreLive extension', async () => {
  // Arrange
  const { chrome, file } = await connect('/Applications/CoreLive.app')

  // Act
  const isSaved = await chrome.set(true)

  // Assert
  expect(isSaved).toBe(true)
  expect(await chrome.isOn()).toBe(true)
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
    name: 'com.corelive.app',
    description: 'CoreLive for Mac',
    path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
    type: 'stdio',
    allowed_origins: ['chrome-extension://imhjoceiogmonhoghbncoenjhjgbpina/'],
  })
})

// Value: protects=turning it off; fails_when=Chrome could still start the helper, or helpers of other apps are deleted; no_claim=none beyond protects.
test('turning it off deletes only the file of CoreLive', async () => {
  // Arrange
  const { chrome, file } = await connect('/Applications/CoreLive.app')
  await chrome.set(true)
  const other = join(file, '../com.example.other.json')
  await writeFile(other, '{}')

  // Act
  const isSaved = await chrome.set(false)

  // Assert
  expect(isSaved).toBe(true)
  expect(await chrome.isOn()).toBe(false)
  expect(await readFile(other, 'utf8')).toBe('{}')
})

// Value: protects=the connection after the app was moved; fails_when=Chrome keeps starting the old path; no_claim=when the app calls it.
test.each([
  '{"path":"/Users/ann/Downloads/CoreLive.app/Contents/Helpers/corelive-mcp"}',
  'not JSON',
])('a file with %s is written again for the running app', async (saved) => {
  // Arrange
  const { chrome, file } = await connect('/Applications/CoreLive.app')
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, saved)

  // Act
  await chrome.repair()

  // Assert
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  })
})

// Value: protects=the user's choice at every start; fails_when=a start turns the connection on; no_claim=none beyond protects.
test('a start does not turn the connection on', async () => {
  // Arrange
  const { chrome } = await connect('/Applications/CoreLive.app')

  // Act
  await chrome.repair()

  // Assert
  expect(await chrome.isOn()).toBe(false)
})

// Value: protects=the installed app's connection from development runs; fails_when=one of them takes it over or deletes it; no_claim=none beyond protects.
test('a development run changes nothing and says so', async () => {
  // Arrange
  const installed = await connect('/Applications/CoreLive.app')
  await installed.chrome.set(true)
  const development = await connect('/work/Electron.app', false, installed.home)

  // Act
  const isSaved = await development.chrome.set(false)
  await development.chrome.repair()
  const isShown = development.chrome.showFolder()

  // Assert
  expect({ isSaved, isShown }).toEqual({ isSaved: false, isShown: false })
  expect(development.reveal).not.toHaveBeenCalled()
  expect(JSON.parse(await readFile(installed.file, 'utf8'))).toMatchObject({
    path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  })
})

// Value: protects=the switch's truth; fails_when=a failed save is reported as saved; no_claim=other file system errors.
test('a folder that cannot be written keeps the switch off', async () => {
  // Arrange — a file stands where Chrome's folder should be.
  const { chrome, home } = await connect('/Applications/CoreLive.app')
  await writeFile(join(home, 'Library'), '')

  // Act
  const isSaved = await chrome.set(true)

  // Assert
  expect(isSaved).toBe(false)
  expect(await chrome.isOn()).toBe(false)
})

// Value: protects=the button in Settings; fails_when=Finder shows another folder; no_claim=Finder itself.
test('the button shows the extension inside the running app', async () => {
  // Arrange
  const { chrome, reveal } = await connect('/Applications/CoreLive.app')

  // Act
  const isShown = chrome.showFolder()

  // Assert
  expect(isShown).toBe(true)
  expect(reveal).toHaveBeenCalledWith(
    '/Applications/CoreLive.app/Contents/Resources/chrome-extension',
  )
})
