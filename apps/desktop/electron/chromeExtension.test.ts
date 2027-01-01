import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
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
async function connect(
  app: string,
  isPackaged = true,
  home?: string,
  hasOwnDataFolder = false,
) {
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
      hasOwnDataFolder,
      reveal,
    }),
  }
}

// Value: protects=the file Chrome reads; fails_when=its place, name, path or allowed extension is wrong; no_claim=that Chrome accepts it, which the run in Chromium covers.
test('turning it on names the helper of this app and only the two CoreLive extensions, from the folder and from the store', async () => {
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
    allowed_origins: [
      'chrome-extension://imhjoceiogmonhoghbncoenjhjgbpina/',
      'chrome-extension://phcabahjpjmhpdbddagjbogkjmiidifp/',
    ],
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

// Value: protects=Chrome's connection with the installed app; fails_when=a test build with its own data folder points Chrome at itself; no_claim=that main reads the switch.
test('a build that runs with its own data folder leaves the installed connection alone', async () => {
  // Arrange
  const {
    chrome: installed,
    file,
    home,
  } = await connect('/Applications/CoreLive.app')
  await installed.set(true)
  const { chrome: testBuild } = await connect(
    '/tmp/qa/CoreLive.app',
    true,
    home,
    true,
  )

  // Act
  await testBuild.repair()

  // Assert
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  })
})

// Value: protects=turning it off right after a start; fails_when=the repair that still runs writes the file again; no_claim=other programs that change the file.
test('turning it off while the start still repairs the file wins', async () => {
  // Arrange
  const { chrome, file } = await connect('/Applications/CoreLive.app')
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, '{"path":"/old/corelive-mcp"}')

  // Act
  const repaired = chrome.repair()
  const isSaved = await chrome.set(false)
  await repaired

  // Assert
  expect(isSaved).toBe(true)
  expect(await chrome.isOn()).toBe(false)
})

// Value: protects=what Chrome reads while the file is written; fails_when=the file is emptied first, or a failed write destroys the working one or leaves its own file; no_claim=a power loss.
test('the file is replaced in one step, and a failed change keeps the working one', async () => {
  // Arrange — a folder in which nothing new can be made, as on a full or protected disk.
  const { chrome, file } = await connect('/Applications/CoreLive.app')
  await chrome.set(true)
  const before = await stat(file)
  await chrome.set(true)
  const after = await stat(file)
  await chmod(join(file, '..'), 0o500)

  // Act
  const isSaved = await chrome.set(true)
  await chmod(join(file, '..'), 0o700)

  // Assert
  expect(after.ino).not.toBe(before.ino)
  expect(isSaved).toBe(false)
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    name: 'com.corelive.app',
  })
  expect(await readdir(join(file, '..'))).toEqual(['com.corelive.app.json'])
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

// Value: protects=the connection of the installed app; fails_when=a second copy with its own data folder replaces or deletes it; no_claim=how main.ts notices the folder.
test('the switch of a copy with its own data folder changes nothing', async () => {
  // Arrange
  const installed = await connect('/Applications/CoreLive.app')
  await installed.chrome.set(true)
  const before = await readFile(installed.file, 'utf8')
  expect(JSON.parse(before)).toMatchObject({
    path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
    allowed_origins: [
      'chrome-extension://imhjoceiogmonhoghbncoenjhjgbpina/',
      'chrome-extension://phcabahjpjmhpdbddagjbogkjmiidifp/',
    ],
  })
  const copy = await connect('/tmp/CoreLive.app', true, installed.home, true)

  // Act
  const answers = [await copy.chrome.set(true), await copy.chrome.set(false)]

  // Assert
  expect(answers).toEqual([false, false])
  expect(await readFile(installed.file, 'utf8')).toBe(before)
})

// Value: protects=a connection that was edited by hand; fails_when=Settings says On while Chrome refuses the file; no_claim=that Chrome accepts it.
test('a file with the right place but without the extension is repaired at the start', async () => {
  // Arrange
  const { chrome, file } = await connect('/Applications/CoreLive.app')
  await chrome.set(true)
  const before = await readFile(file, 'utf8')
  await writeFile(
    file,
    JSON.stringify({ ...JSON.parse(before), allowed_origins: [] }),
  )

  // Act
  await chrome.repair()

  // Assert
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
    name: 'com.corelive.app',
    description: 'CoreLive for Mac',
    path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
    type: 'stdio',
    allowed_origins: [
      'chrome-extension://imhjoceiogmonhoghbncoenjhjgbpina/',
      'chrome-extension://phcabahjpjmhpdbddagjbogkjmiidifp/',
    ],
  })
})

// Value: protects=somebody who turned the switch on before the extension was in the store; fails_when=the extension from the store gets no answer until they turn the switch off and on; no_claim=that main calls it at the start.
test('after an update, a connection of an older CoreLive also names the extension from the store', async () => {
  // Arrange: the file as 0.37.0 wrote it
  const { chrome, file } = await connect('/Applications/CoreLive.app')
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(
    file,
    JSON.stringify({
      name: 'com.corelive.app',
      description: 'CoreLive for Mac',
      path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
      type: 'stdio',
      allowed_origins: ['chrome-extension://imhjoceiogmonhoghbncoenjhjgbpina/'],
    }),
  )

  // Act
  await chrome.repair()

  // Assert
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    allowed_origins: [
      'chrome-extension://imhjoceiogmonhoghbncoenjhjgbpina/',
      'chrome-extension://phcabahjpjmhpdbddagjbogkjmiidifp/',
    ],
  })
})

// Value: protects=Chrome's connection with the app that stays; fails_when=a start from the DMG or from Downloads points Chrome at a path that goes away; no_claim=that main knows where it runs.
test('a CoreLive outside Applications does not change where Chrome looks', async () => {
  // Arrange
  const {
    chrome: installed,
    file,
    home,
  } = await connect('/Applications/CoreLive.app')
  await installed.set(true)
  const fromTheDmg = createChromeExtension({
    resources: '/Volumes/CoreLive 0.34.0/CoreLive.app/Contents/Resources',
    home,
    isPackaged: true,
    isInApplications: false,
    reveal: vi.fn(),
  })

  // Act
  await fromTheDmg.repair()
  const isSaved = await fromTheDmg.set(true)

  // Assert
  expect(isSaved).toBe(false)
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    path: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  })
})
