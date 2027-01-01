import type * as ChildProcess from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { AppPlace } from '@corelive/desktop-contract/app-place'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import {
  createApplicationsFolder,
  describeThisCopy,
} from './applicationsFolder'

const electron = vi.hoisted(() => ({
  app: {
    isPackaged: true,
    getVersion: vi.fn(() => '0.34.0'),
    isInApplicationsFolder: vi.fn(() => false),
    getPath: vi.fn(() => ''),
    once: vi.fn(),
    quit: vi.fn(),
  },
  dialog: {
    showMessageBox: vi.fn(async (_options: unknown) => ({ response: 1 })),
  },
  shell: { trashItem: vi.fn() },
}))
const processes = vi.hoisted(() => ({ spawn: vi.fn(), execFile: vi.fn() }))
/** What the two windows can ask main, by channel. */
const handlers = vi.hoisted(
  () => new Map<string, (event?: { sender: unknown }) => unknown>(),
)
/** Every place that main sent to a window, oldest first. */
const sent = vi.hoisted(() => [] as { window: unknown; place: unknown }[])

vi.mock('electron', () => electron)
vi.mock('node:child_process', () => processes)
vi.mock('./logger', () => ({ log: { error: vi.fn() } }))
vi.mock('./ipc/typedHandle', () => ({
  typedHandle: (
    channel: string,
    handler: (event?: { sender: unknown }) => unknown,
  ) => handlers.set(channel, handler),
}))
vi.mock('./ipc/typedSend', () => ({
  typedSend: (window: unknown, _channel: string, place: unknown) =>
    sent.push({ window, place }),
}))

/** The Applications folder of a test, and the disk with the DMG. */
let applications: string
let dmg: string
let temp: string

beforeEach(() => {
  applications = mkdtempSync(join(tmpdir(), 'corelive-applications-'))
  dmg = mkdtempSync(join(tmpdir(), 'corelive-dmg-'))
  temp = mkdtempSync(join(tmpdir(), 'corelive-temp-'))
  electron.app.getPath.mockReturnValue(temp)
  electron.app.isPackaged = true
  electron.app.getVersion.mockReturnValue('0.34.0')
  electron.app.isInApplicationsFolder.mockReturnValue(false)
  electron.app.quit.mockReset()
  electron.dialog.showMessageBox.mockReset().mockResolvedValue({ response: 1 })
  electron.shell.trashItem
    .mockReset()
    .mockImplementation(async (path: string) =>
      rmSync(path, { recursive: true }),
    )
  processes.spawn.mockReset().mockReturnValue({ unref: vi.fn() })
  processes.execFile.mockReset().mockImplementation(runTool)
  handlers.clear()
  sent.length = 0
})

afterEach(() => {
  chmodSync(applications, 0o755)
  for (const folder of [applications, dmg, temp])
    rmSync(folder, { recursive: true, force: true })
})

type Done = (error: Error | null) => void
/** The tools of macOS with what the tests need of them, because CI runs on Linux. */
function runTool(
  tool: string,
  args: string[],
  _options: unknown,
  done: Done,
): void {
  if (tool === '/usr/bin/ditto') cpSync(args[0]!, args[1]!, { recursive: true })
  if (tool === '/usr/bin/xattr') rmSync(join(args[3]!, args[2]!))
  if (tool === '/bin/rm') rmSync(args[1]!, { recursive: true, force: true })
  if (tool === '/bin/mv') renameSync(args[0]!, args[1]!)
  // The person gives the password, and the finished copy takes its place.
  if (tool === '/usr/bin/osascript') {
    chmodSync(applications, 0o755)
    rmSync(args[4]!, { recursive: true, force: true })
    renameSync(args[3]!, args[4]!)
  }
  done(null)
}

/** The version of the CoreLive in Applications, or null without one. */
function installedVersion(): string | null {
  const plist = join(applications, 'CoreLive.app/Contents/Info.plist')
  if (!existsSync(plist)) return null
  return readFileSync(plist, 'utf8').match(/<string>(\d[^<]*)</)![1]!
}

/** Puts an app with an Info.plist into a folder, as the Finder would. */
function installApp(
  name: string,
  version: string,
  { id = 'com.corelive.app', folder = applications } = {},
): string {
  const bundle = join(folder, name)
  mkdirSync(join(bundle, 'Contents'), { recursive: true })
  writeFileSync(
    join(bundle, 'Contents/Info.plist'),
    /* eslint-disable no-restricted-syntax -- a file for macOS, not a text */
    `<plist version="1.0"><dict>
    <key>CFBundleIdentifier</key>
    <string>${id}</string>
    <key>CFBundleShortVersionString</key>
    <string>${version}</string>
  </dict></plist>`,
    /* eslint-enable no-restricted-syntax */
  )
  // Stands for the mark of a download, which macOS keeps beside the files.
  writeFileSync(join(bundle, 'com.apple.quarantine'), '')
  return bundle
}

/** Starts a CoreLive with config.json as the last one left it. */
function start({
  bundle = installApp('CoreLive.app', '0.34.0', { folder: dmg }),
  settings = new Map<string, unknown>(),
  hasOwnDataFolder = false,
  saveWriting = async () => true,
  prepareQuit = async () => true,
}: {
  bundle?: string
  settings?: Map<string, unknown>
  hasOwnDataFolder?: boolean
  saveWriting?: () => Promise<boolean>
  prepareQuit?: () => Promise<boolean>
} = {}) {
  const window = (name: string) => ({
    isDestroyed: () => false,
    webContents: name,
  })
  const folder = createApplicationsFolder({
    bundle,
    hasOwnDataFolder,
    config: {
      get: ((path: string, fallback: unknown) =>
        settings.get(path) ?? fallback) as never,
      set: (path, value) => {
        settings.set(path, value)
        return true
      },
    },
    windows: {
      getLiveEditorWindow: () => window('LiveEditor') as never,
      getSettingsWindow: () => window('Settings') as never,
    },
    saveWriting,
    prepareQuit,
    applications,
  })
  return {
    folder,
    settings,
    /** Presses "Move to Applications" in a window. */
    move: async (window = 'LiveEditor') =>
      handlers.get('app-move')!({ sender: window }),
  }
}

/** Starts the CoreLive in Applications after the one before it quit. */
function startInApplications(settings: Map<string, unknown>) {
  electron.app.isInApplicationsFolder.mockReturnValue(true)
  return start({ bundle: join(applications, 'CoreLive.app'), settings })
}

/** The app that opens once this process is gone, or null when nothing was asked to. */
function openedAfterQuit(): string | null {
  const call = processes.spawn.mock.calls.at(-1)
  return call ? call[1].at(-1) : null
}

// Value: protects=the offer for someone who opened CoreLive in the window of the DMG; fails_when=it is missing or claims something else; no_claim=when LiveEditor shows it.
test('a CoreLive that runs from the DMG says that it is not in Applications and offers the move', () => {
  // Arrange / Act
  start()

  // Assert
  expect(handlers.get('app-place')!()).toEqual({
    needsMove: true,
    isMoving: false,
    message: 'CoreLive is not in your Applications folder yet.',
  })
})

// Value: protects=people who are done with the installation; fails_when=they are asked to move an app that is in its place; no_claim=none beyond protects.
test('a CoreLive in Applications has nothing to say and moves nothing', async () => {
  // Arrange
  const { folder, move } = startInApplications(new Map())

  // Act
  await move()

  // Assert
  expect(folder.place()).toEqual({
    needsMove: false,
    isMoving: false,
    message: null,
  })
  expect(folder.offerMove()).toBe(false)
  expect(installedVersion()).toBeNull()
})

// Value: protects=the real app of a person who tests a build; fails_when=a test build or a development run can replace it; no_claim=none beyond protects.
test.each([
  ['a test build with its own data folder', true, true],
  ['a development run', false, false],
])(
  '%s never replaces the app in Applications',
  async (_name, isPackaged, hasOwnDataFolder) => {
    // Arrange
    electron.app.isPackaged = isPackaged
    const { folder, move } = start({ hasOwnDataFolder })

    // Act
    await move()

    // Assert
    expect(folder.place().needsMove).toBe(false)
    expect(installedVersion()).toBeNull()
  },
)

// Value: protects=truth when an older CoreLive is installed; fails_when=the sentence says that none is there; no_claim=none beyond protects.
test('with a CoreLive already in Applications, the sentence says that this is another one', async () => {
  // Arrange
  installApp('CoreLive.app', '0.33.0')

  // Act
  const { folder } = start()

  // Assert
  await vi.waitFor(() =>
    expect(folder.place().message).toBe(
      'This is not the CoreLive in your Applications folder.',
    ),
  )
})

// Value: protects=letters typed just before the press; fails_when=the copy starts before the writing is on the disk; no_claim=that the disk really has it, which the flush of LiveEditor covers.
test('the move waits until the writing is saved, and both windows show that it runs', async () => {
  // Arrange
  let finishSaving = (_isSaved: boolean): void => undefined
  const { move } = start({
    saveWriting: async () =>
      new Promise((resolve) => {
        finishSaving = resolve
      }),
  })

  // Act
  const moving = move()

  // Assert
  expect(sent).toEqual([
    {
      window: 'LiveEditor',
      place: {
        needsMove: true,
        isMoving: true,
        message: 'Moving CoreLive to your Applications folder…',
      },
    },
    {
      window: 'Settings',
      place: {
        needsMove: true,
        isMoving: true,
        message: 'Moving CoreLive to your Applications folder…',
      },
    },
  ])
  expect(installedVersion()).toBeNull()

  // Act: the second save, before the quit, has nothing to wait for.
  finishSaving(true)
  await vi.waitFor(() => expect(installedVersion()).toBe('0.34.0'))
  await vi.waitFor(() => {
    finishSaving(true)
    expect(electron.app.quit).toHaveBeenCalledTimes(1)
  })
  await moving

  // Assert
  expect(openedAfterQuit()).toBe(join(applications, 'CoreLive.app'))
})

// Value: protects=one move at a time; fails_when=a second press starts a second copy; no_claim=none beyond protects.
test('a second press during the move does nothing', async () => {
  // Arrange
  const { move } = start()

  // Act
  await Promise.all([move(), move()])

  // Assert
  expect(electron.app.quit).toHaveBeenCalledTimes(1)
})

// Value: protects=writing that the disk refuses; fails_when=CoreLive leaves it behind, or says nothing; no_claim=none beyond protects.
test('CoreLive stays where it is when the writing cannot be saved', async () => {
  // Arrange
  const { folder, move } = start({ saveWriting: async () => false })

  // Act
  await move()

  // Assert
  expect(installedVersion()).toBeNull()
  expect(folder.place()).toEqual({
    needsMove: true,
    isMoving: false,
    message:
      'CoreLive was not moved, because your writing was not saved. Please try again.',
  })
})

// Value: protects=letters typed while the app is copied; fails_when=CoreLive hides that it could not save them at the end; no_claim=none beyond protects.
test('CoreLive says so when it has to stay open after the copy', async () => {
  // Arrange
  const { folder, move } = start({ prepareQuit: async () => false })

  // Act
  await move()

  // Assert
  expect(folder.place()).toEqual({
    needsMove: true,
    isMoving: false,
    message:
      'CoreLive is in your Applications folder. Quit this one, then open it there.',
  })
})

// Value: protects=the last letters before the quit, also in the middle of a word in Japanese; fails_when=CoreLive asks the note to quit without waiting for that word; no_claim=the wait itself, which LiveEditor does.
test('after the copy, CoreLive waits for the writing again and then quits', async () => {
  // Arrange
  const steps: string[] = []
  const { move } = start({
    saveWriting: async () => {
      steps.push(`save, ${installedVersion() ?? 'nothing'} in Applications`)
      return true
    },
    prepareQuit: async () => {
      steps.push('quit')
      return true
    },
  })

  // Act
  await move()

  // Assert
  expect(steps).toEqual([
    'save, nothing in Applications',
    'save, 0.34.0 in Applications',
    'quit',
  ])
})

// Value: protects=a quiet window after the move; fails_when=the sentence stays for days, or comes back when a window opens again; no_claim=none beyond protects.
test('the sentence of the new start goes away after 30 seconds', async () => {
  // Arrange
  vi.useFakeTimers()
  onTestFinished((): void => {
    vi.useRealTimers()
  })
  const settings = new Map<string, unknown>([
    ['applicationsNotice', 'CoreLive is in your Applications folder now.'],
  ])
  const { folder } = startInApplications(settings)

  // Act
  const before = folder.place().message
  vi.advanceTimersByTime(30_000)

  // Assert
  expect(before).toBe('CoreLive is in your Applications folder now.')
  expect(folder.place().message).toBeNull()
  expect(sent.at(-1)).toEqual({
    window: 'Settings',
    place: { needsMove: false, isMoving: false, message: null },
  })
})

// Value: protects=the answer after the move; fails_when=the new start says nothing, or says it at every start; no_claim=how long LiveEditor shows it.
test('the first start in Applications says that CoreLive arrived, and the next one does not', async () => {
  // Arrange
  const { move, settings } = start()

  // Act
  await move()
  const first = startInApplications(settings).folder.place()
  const second = startInApplications(settings).folder.place()

  // Assert
  expect(first).toEqual({
    needsMove: false,
    isMoving: false,
    message: 'CoreLive is in your Applications folder now.',
  })
  expect(second.message).toBeNull()
})

// Value: protects=the app that was there, and knowing what became of it; fails_when=it is gone for good, or replaced without a word; no_claim=none beyond protects.
test.each([
  [
    'an older one',
    '0.32.1',
    'CoreLive is in your Applications folder now, in place of version 0.32.1 Alpha.',
  ],
  ['an equal one', '0.34.0', 'CoreLive is in your Applications folder now.'],
])(
  'with %s in Applications, CoreLive takes its place and says it',
  async (_name, version, message) => {
    // Arrange
    const old = installApp('CoreLive.app', version)
    const { move, settings } = start()

    // Act
    await move()

    // Assert
    expect(installedVersion()).toBe('0.34.0')
    expect(electron.shell.trashItem).toHaveBeenCalledExactlyOnceWith(old)
    expect(startInApplications(settings).folder.place().message).toBe(message)
  },
)

// Value: protects=a newer app; fails_when=an old DMG replaces it; no_claim=none beyond protects.
test('a newer CoreLive in Applications stays, opens instead, and says why', async () => {
  // Arrange
  const newer = installApp('CoreLive.app', '0.100.0')
  const { move, settings } = start()

  // Act
  await move()

  // Assert
  expect(installedVersion()).toBe('0.100.0')
  expect(openedAfterQuit()).toBe(newer)
  expect(electron.app.quit).toHaveBeenCalledTimes(1)
  expect(startInApplications(settings).folder.place().message).toBe(
    'Your Applications folder has a newer CoreLive, so that one opened.',
  )
})

// Value: protects=writing when a newer app takes over; fails_when=CoreLive quits before the writing is safe; no_claim=none beyond protects.
test('CoreLive does not leave to a newer one while the writing is not saved', async () => {
  // Arrange
  installApp('CoreLive.app', '0.100.0')
  const { folder, move } = start({ prepareQuit: async () => false })

  // Act
  await move()

  // Assert
  expect(electron.app.quit).not.toHaveBeenCalled()
  expect(openedAfterQuit()).toBeNull()
  expect(folder.place().message).toBe(
    'CoreLive is in your Applications folder. Quit this one, then open it there.',
  )
})

// Value: protects=an app that is not an older CoreLive for sure; fails_when=it goes to the Trash; no_claim=none beyond protects.
test.each([
  ['another app with the name CoreLive.app', 'com.example.radio', 0o644],
  ['a CoreLive.app that this person may not read', 'com.corelive.app', 0o000],
])('%s is not replaced', async (_name, id, mode) => {
  // Arrange
  const other = installApp('CoreLive.app', '0.1.0', { id })
  chmodSync(join(other, 'Contents/Info.plist'), mode)
  const { folder, move } = start()

  // Act
  await move()

  // Assert
  chmodSync(join(other, 'Contents/Info.plist'), 0o644)
  expect(installedVersion()).toBe('0.1.0')
  expect(folder.place()).toEqual({
    needsMove: true,
    isMoving: false,
    message:
      'CoreLive could not be moved. Drag it from the Finder to Applications.',
  })
})

// Value: protects=the app that was there and the way on; fails_when=a refused password or a full disk deletes it, CoreLive quits, hides the reason, leaves half a copy, or offers no second try; no_claim=the password window of macOS.
test.each([
  [
    'the person refuses the password',
    '/usr/bin/osascript',
    'User canceled. (-128)',
  ],
  ['the disk is full', '/usr/bin/ditto', 'No space left on device'],
])(
  'when %s, the old app and this one stay, and a second try can work',
  async (_name, failingTool, reason) => {
    // Arrange
    installApp('CoreLive.app', '0.33.0')
    chmodSync(applications, 0o555)
    const { folder, move, settings } = start()
    processes.execFile.mockImplementation((tool, args, options, done) => {
      if (tool !== failingTool) return runTool(tool, args, options, done)
      if (tool === '/usr/bin/ditto') mkdirSync(args[1])
      done(new Error(reason))
    })

    // Act
    await move()

    // Assert
    expect(folder.place()).toEqual({
      needsMove: true,
      isMoving: false,
      message:
        'CoreLive could not be moved. Drag it from the Finder to Applications.',
    })
    expect(installedVersion()).toBe('0.33.0')
    expect(readdirSync(temp)).toEqual([])
    expect(electron.app.quit).not.toHaveBeenCalled()
    expect(settings.get('applicationsNotice')).toBeUndefined()

    // Act: the password is given, and the disk has room.
    processes.execFile.mockImplementation(runTool)
    await move()

    // Assert
    expect(installedVersion()).toBe('0.34.0')
    expect(electron.app.quit).toHaveBeenCalledTimes(1)
  },
)

// Value: protects=the move with a password, which no other test runs for real; fails_when=AppleScript cannot read the script; no_claim=what the script does, which only a Mac with an administrator shows.
test.runIf(process.platform === 'darwin')(
  'macOS can read the script that asks for the password',
  async () => {
    // Arrange
    const { execFileSync } =
      await vi.importActual<typeof ChildProcess>('node:child_process')
    chmodSync(applications, 0o555)
    const { move } = start()
    await move()
    const script = processes.execFile.mock.calls.find(
      ([tool]) => tool === '/usr/bin/osascript',
    )![1][1]

    // Act
    const compile = () =>
      execFileSync('/usr/bin/osacompile', [
        '-o',
        join(temp, 'script.scpt'),
        '-e',
        script,
      ])

    // Assert
    expect(compile).not.toThrow()
  },
)

// Value: protects=one CoreLive in Applications after a second download; fails_when="CoreLive 2.app" stands beside the old one, or keeps the mark of a download, so that macOS runs it from a read-only place again; no_claim=none beyond protects.
test('a second download called "CoreLive 2" takes the place of the old CoreLive', async () => {
  // Arrange
  installApp('CoreLive.app', '0.33.0')
  const { move } = start({
    bundle: installApp('CoreLive 2.app', '0.34.0', { folder: dmg }),
  })

  // Act
  await move()

  // Assert
  expect(readdirSync(applications)).toEqual(['CoreLive.app'])
  expect(readdirSync(join(applications, 'CoreLive.app'))).toEqual(['Contents'])
  expect(installedVersion()).toBe('0.34.0')
  expect(openedAfterQuit()).toBe(join(applications, 'CoreLive.app'))
})

// Value: protects=an answer for someone who opens a second copy; fails_when=the window only comes to the front, and a newer copy seems to run; no_claim=that the window comes to the front.
test.each([
  ['the same version', '0.34.0', 'CoreLive was already open.'],
  [
    'a newer version',
    '0.35.0',
    'CoreLive was already open. Quit it, then open version 0.35.0 Alpha.',
  ],
])(
  'opening %s from the DMG while CoreLive runs in Applications says that it was open',
  async (_name, version, message) => {
    // Arrange
    const { folder } = startInApplications(new Map())

    // Act
    await folder.opened([], {
      bundle: '/Volumes/CoreLive/CoreLive.app',
      version,
      isInApplications: false,
    })

    // Assert
    expect(folder.place()).toEqual({
      needsMove: false,
      isMoving: false,
      message,
    })
    expect(electron.app.quit).not.toHaveBeenCalled()
  },
)

// Value: protects=someone who drags the app by hand and opens it there; fails_when=the copy from the DMG keeps running in its place; no_claim=none beyond protects.
test('the CoreLive from the DMG makes room when the one in Applications is opened', async () => {
  // Arrange
  const dragged = installApp('CoreLive.app', '0.34.0')
  const { folder, settings } = start()
  electron.app.isInApplicationsFolder.mockReturnValue(true)

  // Act
  await folder.opened([], describeThisCopy(dragged))

  // Assert
  expect(openedAfterQuit()).toBe(dragged)
  expect(electron.app.quit).toHaveBeenCalledTimes(1)
  expect(startInApplications(settings).folder.place().message).toBe(
    'CoreLive is in your Applications folder now.',
  )
})

// Value: protects=the newest CoreLive that the person has; fails_when=an older one takes over and says that everything is fine; no_claim=none beyond protects.
test('a CoreLive from the DMG does not make room for an older one in Applications', async () => {
  // Arrange
  const { folder } = start()

  // Act
  await folder.opened([], {
    bundle: '/Applications/CoreLive.app',
    version: '0.33.0',
    isInApplications: true,
  })

  // Assert
  expect(electron.app.quit).not.toHaveBeenCalled()
  expect(folder.place()).toEqual({
    needsMove: true,
    isMoving: false,
    message: 'This CoreLive is newer than the one in your Applications folder.',
  })
})

// Value: protects=knowing which of two downloads runs; fails_when=opening the newer one only shows the older one, and the move installs that; no_claim=none beyond protects.
test('opening a newer DMG while an older CoreLive runs from Downloads says how to get the newer one', async () => {
  // Arrange
  const { folder } = start()

  // Act
  await folder.opened([], {
    bundle: '/Volumes/CoreLive 0.35.0/CoreLive.app',
    version: '0.35.0',
    isInApplications: false,
  })

  // Assert
  expect(folder.place().message).toBe(
    'CoreLive was already open. Quit it, then open version 0.35.0 Alpha.',
  )
})

// Value: protects=writing while an agent works; fails_when=its helper makes CoreLive quit, or an old version without data does; no_claim=none beyond protects.
test.each([
  [
    'the helper of an agent',
    ['CoreLive', '--corelive-mcp-background'],
    {
      bundle: '/Applications/CoreLive.app',
      version: '0.34.0',
      isInApplications: true,
    },
  ],
  ['an older CoreLive, which sends nothing', ['CoreLive'], {}],
])('%s does not make CoreLive quit', async (_name, commandLine, data) => {
  // Arrange
  const { folder } = start()

  // Act
  await folder.opened(commandLine, data)

  // Assert
  expect(electron.app.quit).not.toHaveBeenCalled()
  expect(folder.place().needsMove).toBe(true)
})

// Value: protects="Check for Updates" outside Applications; fails_when=it says nothing, or its button does nothing; no_claim=which menu asks.
test('asking for updates from the DMG offers the move, and its button moves the app', async () => {
  // Arrange
  const { folder } = start()
  electron.dialog.showMessageBox.mockResolvedValue({ response: 0 })

  // Act
  const isOffered = folder.offerMove()
  await vi.waitFor(() => expect(electron.app.quit).toHaveBeenCalledTimes(1))

  // Assert
  expect(isOffered).toBe(true)
  expect(installedVersion()).toBe('0.34.0')
  expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(1)
  expect(electron.dialog.showMessageBox).toHaveBeenCalledWith({
    type: 'info',
    message: 'CoreLive is not in your Applications folder yet.',
    detail: 'CoreLive can update itself only there.',
    buttons: ['Move to Applications', 'Not Now'],
    defaultId: 0,
    cancelId: 1,
  })
})

// Value: protects=the answer to a press in that dialog; fails_when=a failed move ends in silence while LiveEditor is hidden; no_claim=none beyond protects.
test('a move that fails after "Check for Updates" says why in a dialog', async () => {
  // Arrange
  const { folder } = start()
  electron.dialog.showMessageBox.mockResolvedValue({ response: 0 })
  processes.execFile.mockImplementation((_tool, _args, _options, done: Done) =>
    done(new Error('No space left on device')),
  )

  // Act
  folder.offerMove()

  // Assert
  await vi.waitFor(() =>
    expect(electron.dialog.showMessageBox).toHaveBeenLastCalledWith({
      type: 'warning',
      message:
        'CoreLive could not be moved. Drag it from the Finder to Applications.',
      buttons: ['OK'],
    }),
  )
})

// Value: protects=a person who pressed the button in Settings; fails_when=Settings keeps the old sentence, or a dialog says it a second time; no_claim=none beyond protects.
test('a move that fails after a press in Settings says why there, and in no dialog', async () => {
  // Arrange
  const { move } = start({ saveWriting: async () => false })

  // Act
  await move('Settings')

  // Assert
  expect(sent.at(-1)).toEqual({
    window: 'Settings',
    place: {
      needsMove: true,
      isMoving: false,
      message:
        'CoreLive was not moved, because your writing was not saved. Please try again.',
    },
  })
  expect(electron.dialog.showMessageBox).not.toHaveBeenCalled()
})

// Value: protects=a person who says "Not Now"; fails_when=the app moves anyway; no_claim=none beyond protects.
test('"Not Now" leaves CoreLive where it is', async () => {
  // Arrange
  const { folder } = start()

  // Act
  folder.offerMove()
  await vi.waitFor(() =>
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(1),
  )
  await Promise.resolve()

  // Assert
  expect(installedVersion()).toBeNull()
  expect((handlers.get('app-place')!() as AppPlace).message).toBe(
    'CoreLive is not in your Applications folder yet.',
  )
})
