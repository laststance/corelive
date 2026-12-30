/**
 * @fileoverview Opening text files as notes and saving notes to files, on real files and a real workspace.
 *
 * Value: protects=the file holds exactly what the writer wrote, and nothing another app or the writer wrote is
 * lost without a question; fails_when=a save drops the newest typing, changes the file's format, overwrites a
 * foreign change, or a file that is not text becomes a note; no_claim=the system dialogs, which are replaced by
 * answers here, and the menu keys, which the VM check covers.
 */
import { randomUUID } from 'node:crypto'
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  type OfflineEditorSnapshot,
} from '@corelive/desktop-contract/offline-workspace-v2'
import type { BrowserWindow, Dialog, MessageBoxOptions } from 'electron'
import { afterEach, expect, test, vi } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { NoteFiles } from './NoteFiles'
import { workspaceView } from './workspace-worker-protocol'
import { WorkspaceService } from './WorkspaceService'

const general = categoryUuid(1)
const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map(async (path) => rm(path, { recursive: true, force: true })),
  )
})

/**
 * Starts CoreLive's file handling with a workspace, a folder of files and scripted dialog answers.
 * @param note - What the General note holds at first.
 * @example const app = await startApp('Buy milk')
 */
async function startApp(note = '') {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-files-'))
  directories.push(directory)
  const workspaceFile = new AtomicWorkspaceFile({
    directory: join(directory, 'workspace'),
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await workspaceFile.initialize(
    buildDeviceWorkspace({
      categoryNames: ['General', 'Work'],
      notes: { 1: note },
    }),
  )
  const service = new WorkspaceService(workspaceFile)
  let workspace = workspaceView(await workspaceFile.read())
  let editorWindow: {
    isDestroyed: () => boolean
    isVisible: () => boolean
  } | null = null
  /** Typing that the window has not saved yet. */
  let unsaved: string | null = null
  const dialogs = {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
    showMessageBox:
      vi.fn<(options: MessageBoxOptions) => Promise<{ response: number }>>(),
  }
  const execute = async (command: Record<string, unknown>): Promise<void> => {
    workspace = workspaceView(await service.execute(command))
  }
  const noteFiles = new NoteFiles({
    controller: {
      getSnapshot: () =>
        ({
          phase: 'ready',
          generation: 1,
          workspace,
        }) as OfflineEditorSnapshot,
      command: async (generation, command) => {
        await execute(command as Record<string, unknown>)
        return {
          ok: true,
          generation,
          revision: workspace.revision,
          workspace,
        }
      },
      draft: async (_generation, categoryId) => ({
        categoryId,
        draft: (await workspaceFile.read()).drafts[categoryId]!,
      }),
    },
    flush: async () => {
      const typed = unsaved
      unsaved = null
      if (typed !== null)
        await execute({
          type: 'save',
          commandId: randomUUID(),
          categoryId: workspace.selectedCategoryId,
          baseRevision: workspace.draft.revision,
          rows: typed.split('\n').map((text) => ({ id: randomUUID(), text })),
        })
      return true
    },
    dialogs: dialogs as unknown as Dialog,
    getEditorWindow: () => editorWindow as BrowserWindow | null,
    showEditor: () => undefined,
    documentsDirectory: () => directory,
  })
  return {
    noteFiles,
    dialogs,
    path: (name: string) => join(directory, name),
    /** Types into the open note; only a save or an open brings it to the workspace. */
    type: (text: string): void => {
      unsaved = text
    },
    select: async (categoryId: string): Promise<void> =>
      execute({ type: 'select', commandId: randomUUID(), categoryId }),
    deleteSelected: async (): Promise<void> =>
      execute({
        type: 'categoryDelete',
        commandId: randomUUID(),
        categoryId: workspace.selectedCategoryId,
        destinationId: general,
      }),
    /** The writer picks this file in the Open dialog. */
    chooseToOpen: (path: string): void => {
      dialogs.showOpenDialog.mockResolvedValueOnce({
        canceled: false,
        filePaths: [path],
      })
    },
    /** The writer picks this place in the Save dialog. */
    chooseToSave: (path: string): void => {
      dialogs.showSaveDialog.mockResolvedValueOnce({
        canceled: false,
        filePath: path,
      })
    },
    /** The writer presses the button with this label. */
    press: (label: string): void => {
      dialogs.showMessageBox.mockImplementationOnce(async (options) => ({
        response: options.buttons!.indexOf(label),
      }))
    },
    /** The window is hidden or closed under this dialog; Electron then answers like a pressed Save or Open. */
    loseWindowDuring: (
      dialog: 'showOpenDialog' | 'showSaveDialog',
      path: string,
      isClosed: boolean,
    ): void => {
      let isGone = false
      editorWindow = {
        isDestroyed: () => isClosed && isGone,
        isVisible: () => !isGone,
      }
      dialogs[dialog].mockImplementationOnce(async () => {
        isGone = true
        return { canceled: false, filePath: path, filePaths: [path] }
      })
    },
    /** The Dashboard deletes this category while its note still has writing on this Mac. */
    removeOnDashboard: async (categoryId: string): Promise<void> => {
      await workspaceFile.update((current) => ({
        ...current,
        revision: current.revision + 1,
        categories: current.categories.map((category) =>
          category.id === categoryId
            ? { ...category, removed: true }
            : category,
        ),
      }))
      workspace = workspaceView(await workspaceFile.read())
    },
    messages: () =>
      dialogs.showMessageBox.mock.calls.map(([options]) => options.message),
    /** What the writer sees: the selected category, its text, and whether its file holds that text. */
    shown: () => {
      const category = workspace.categories.find(
        ({ id }) => id === workspace.selectedCategoryId,
      )!
      return {
        name: category.name,
        notesOnly: category.notesOnly,
        text: workspace.draft.rows.map(({ text }) => text).join('\n'),
        file: category.file && basename(category.file.path),
        isInFile: category.file?.savedRevision === workspace.draft.revision,
      }
    },
    categoryNames: () => workspace.categories.map(({ name }) => name),
    preserved: async () =>
      (await workspaceFile.read()).recoveryCopies.map(({ text }) => text),
  }
}

test('opening a file shows it as a note of its own, and saving writes the newest typing back', async () => {
  // Arrange
  const app = await startApp('Buy milk')
  const path = app.path('Plan.md')
  await writeFile(path, '# Plan\n\nFirst')
  app.chooseToOpen(path)

  // Act
  await app.noteFiles.open()
  const opened = app.shown()
  app.type('# Plan\n\nFirst\nSecond')
  await app.noteFiles.save()

  // Assert
  expect(opened).toEqual({
    name: 'Plan',
    notesOnly: true,
    text: '# Plan\n\nFirst',
    file: 'Plan.md',
    isInFile: true,
  })
  expect(await readFile(path, 'utf8')).toBe('# Plan\n\nFirst\nSecond')
  expect(app.shown().isInFile).toBe(true)
  expect(app.dialogs.showMessageBox).not.toHaveBeenCalled()
})

test('saving a note without a file asks once and then keeps using that file', async () => {
  // Arrange
  const app = await startApp('Buy milk')
  const path = app.path('Shopping.md')
  app.chooseToSave(path)

  // Act
  await app.noteFiles.save()
  app.type('Buy milk\nBuy eggs')
  await app.noteFiles.save()

  // Assert
  expect(app.dialogs.showSaveDialog).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ defaultPath: app.path('General.md') }),
  )
  expect(await readFile(path, 'utf8')).toBe('Buy milk\nBuy eggs')
  expect(app.shown()).toMatchObject({ name: 'General', file: 'Shopping.md' })
})

test('a canceled dialog changes nothing', async () => {
  // Arrange
  const app = await startApp('Buy milk')
  app.dialogs.showSaveDialog.mockResolvedValueOnce({
    canceled: true,
    filePath: '',
  })
  app.dialogs.showOpenDialog.mockResolvedValueOnce({
    canceled: true,
    filePaths: [],
  })

  // Act
  await app.noteFiles.save()
  await app.noteFiles.open()

  // Assert
  expect(app.shown()).toMatchObject({ text: 'Buy milk', file: null })
  expect(app.categoryNames()).toEqual(['General', 'Work'])
})

test.each([
  [
    'Replace the File',
    { inFile: 'Mine', note: 'Mine', preserved: [] as string[] },
  ],
  [
    'Load the File',
    {
      inFile: 'From another app',
      note: 'From another app',
      preserved: ['Mine'],
    },
  ],
  [
    'Cancel',
    { inFile: 'From another app', note: 'Mine', preserved: [] as string[] },
  ],
])(
  'a file that another app changed is not overwritten without a question: %s',
  async (answer, expected) => {
    // Arrange
    const app = await startApp()
    const path = app.path('Plan.md')
    await writeFile(path, 'First')
    app.chooseToOpen(path)
    await app.noteFiles.open()
    await writeFile(path, 'From another app')
    app.type('Mine')
    app.press(answer)

    // Act
    await app.noteFiles.save()

    // Assert
    expect(app.messages()).toEqual(['“Plan.md” was changed by another app.'])
    expect(await readFile(path, 'utf8')).toBe(expected.inFile)
    expect(app.shown().text).toBe(expected.note)
    expect(await app.preserved()).toEqual(expected.preserved)
  },
)

test('opening a file that has a category selects it, with the newer text when only the file changed', async () => {
  // Arrange
  const app = await startApp()
  const path = app.path('Plan.md')
  await writeFile(path, 'First')
  app.chooseToOpen(path)
  await app.noteFiles.open()
  await app.select(general)
  await writeFile(path, 'Newer')
  // The same file through a link must not get a second category.
  await symlink(path, app.path('Link.md'))
  app.chooseToOpen(app.path('Link.md'))

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.shown()).toMatchObject({ name: 'Plan', text: 'Newer' })
  expect(app.categoryNames()).toEqual(['General', 'Work', 'Plan'])
  expect(app.messages()).toEqual([])
})

test.each([
  ['Load the File', 'Newer', ['Mine']],
  ['Keep My Text', 'Mine', []],
])(
  'opening a file whose note changed too asks which text to keep: %s',
  async (answer, text, preserved) => {
    // Arrange
    const app = await startApp()
    const path = app.path('Plan.md')
    await writeFile(path, 'First')
    app.chooseToOpen(path)
    await app.noteFiles.open()
    app.type('Mine')
    await writeFile(path, 'Newer')
    app.chooseToOpen(path)
    app.press(answer)

    // Act
    await app.noteFiles.open()

    // Assert
    expect(app.messages()).toEqual(['“Plan.md” and its note are different.'])
    expect(app.shown().text).toBe(text)
    expect(await app.preserved()).toEqual(preserved)
    expect(await readFile(path, 'utf8')).toBe('Newer')
  },
)

test('line ends, the byte order mark, a missing last line end and a symbolic link survive an edit', async () => {
  // Arrange
  const app = await startApp()
  const target = app.path('Real.txt')
  const link = app.path('Notes.txt')
  await writeFile(target, '\uFEFFOne\r\nTwo')
  await chmod(target, 0o640)
  await symlink(target, link)
  app.chooseToOpen(link)
  await app.noteFiles.open()
  expect(app.shown().text).toBe('One\nTwo')

  // Act
  app.type('One\nTwo\nThree')
  await app.noteFiles.save()

  // Assert
  expect(await readFile(target, 'utf8')).toBe('\uFEFFOne\r\nTwo\r\nThree')
  expect((await lstat(link)).isSymbolicLink()).toBe(true)
  expect((await lstat(target)).mode & 0o777).toBe(0o640)
})

test('choosing the same file through a symbolic link keeps its line ends and its mark', async () => {
  // Arrange
  const app = await startApp()
  const target = app.path('Real.txt')
  const link = app.path('Notes.txt')
  await writeFile(target, '\uFEFFOne\r\nTwo')
  await symlink(target, link)
  app.chooseToOpen(target)
  await app.noteFiles.open()
  app.type('One\nThree')
  app.chooseToSave(link)

  // Act
  await app.noteFiles.saveAs()

  // Assert
  expect(await readFile(target, 'utf8')).toBe('\uFEFFOne\r\nThree')
  expect((await lstat(link)).isSymbolicLink()).toBe(true)
})

// Value: protects=files the writer did not choose to replace; fails_when=a dialog that ended with its window counts as Save or Open; no_claim=what Electron reports then, which the VM check covers.
test.each([
  { how: 'hidden', isClosed: false },
  { how: 'closed', isClosed: true },
])(
  'when the window is $how under a dialog, no file is written and no note is opened',
  async ({ isClosed }) => {
    // Arrange
    const app = await startApp('My note')
    const path = app.path('General.md')
    await writeFile(path, 'Do not lose this')

    // Act
    app.loseWindowDuring('showSaveDialog', path, isClosed)
    await app.noteFiles.save()
    app.loseWindowDuring('showOpenDialog', path, isClosed)
    await app.noteFiles.open()

    // Assert
    expect(await readFile(path, 'utf8')).toBe('Do not lose this')
    expect(app.shown()).toMatchObject({ text: 'My note', file: null })
    expect(app.categoryNames()).toEqual(['General', 'Work'])
  },
)

// Value: protects=saving without a needless question; fails_when=CoreLive takes its own file for a changed one; no_claim=none beyond protects.
test('a note of 300,000 bytes can be saved again without a question', async () => {
  // Arrange — Japanese text needs three bytes per character.
  const app = await startApp('あ'.repeat(100_000))
  const path = app.path('Long.md')
  app.chooseToSave(path)
  await app.noteFiles.save()

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.messages()).toEqual([])
  expect((await stat(path)).size).toBe(300_000)
})

// Value: protects=saving after a quit between writing the file and remembering it; fails_when=the note's own text counts as a change of another app; no_claim=none beyond protects.
test("a file that already has the note's text is saved without a question", async () => {
  // Arrange
  const app = await startApp('First')
  const path = app.path('Plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('Second')
  await writeFile(path, 'Second')

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.messages()).toEqual([])
  expect(app.shown()).toMatchObject({ text: 'Second', isInFile: true })
})

// Value: protects=writing in a category that was removed on the Dashboard; fails_when=the file is written but not remembered; no_claim=what happens to the category later.
test('the note of a category that was removed on the Dashboard can be saved to a file', async () => {
  // Arrange
  const app = await startApp('Still mine')
  await app.removeOnDashboard(categoryUuid(1))
  app.chooseToSave(app.path('Mine.md'))

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.messages()).toEqual([])
  expect(await readFile(app.path('Mine.md'), 'utf8')).toBe('Still mine')
  expect(app.shown()).toMatchObject({ file: 'Mine.md', isInFile: true })
})

test('a file that another app made too large to read counts as changed and is not loaded', async () => {
  // Arrange — 3 GB on paper; reading it would fail with an error of its own.
  const app = await startApp()
  const path = app.path('Plan.md')
  await writeFile(path, 'First')
  app.chooseToOpen(path)
  await app.noteFiles.open()
  await truncate(path, 3 * 1024 ** 3)
  app.type('Mine')
  app.press('Load the File')
  app.press('OK')

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.messages()).toEqual([
    '“Plan.md” was changed by another app.',
    '“Plan.md” is too long for LiveEditor.',
  ])
  expect(app.shown()).toMatchObject({ text: 'Mine', isInFile: false })
  expect((await stat(path)).size).toBe(3 * 1024 ** 3)
})

test.each([
  ['a picture', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01])],
  ['Shift JIS text', Buffer.from([0x93, 0xfa, 0x96, 0x7b])],
])('%s is refused and makes no category', async (_label, bytes) => {
  // Arrange
  const app = await startApp('Buy milk')
  const path = app.path('Other.txt')
  await writeFile(path, bytes)
  app.chooseToOpen(path)
  app.press('OK')

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.messages()).toEqual([
    '“Other.txt” is not a text file CoreLive can read.',
  ])
  expect(app.shown().text).toBe('Buy milk')
  expect(app.categoryNames()).toEqual(['General', 'Work'])
})

test.each([
  ['one character too long', 'あ'.repeat(51_001)],
  ['far too large', 'x'.repeat(5_000_000)],
])('a file that is %s is refused', async (_label, text) => {
  // Arrange
  const app = await startApp()
  const path = app.path('Long.txt')
  await writeFile(path, text)
  app.chooseToOpen(path)
  app.press('OK')

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.messages()).toEqual(['“Long.txt” is too long for LiveEditor.'])
  expect(app.categoryNames()).toEqual(['General', 'Work'])
})

test('a failed write says so, keeps the note, and the next save works', async () => {
  // Arrange
  const app = await startApp()
  const path = app.path('Plan.md')
  await writeFile(path, 'First')
  app.chooseToOpen(path)
  await app.noteFiles.open()
  await chmod(path, 0o444)
  app.type('Second')
  app.press('OK')

  // Act
  await app.noteFiles.save()
  const afterFailure = app.shown()
  await chmod(path, 0o644)
  await app.noteFiles.save()

  // Assert
  expect(app.messages()).toEqual(['Could not save “Plan.md”.'])
  expect(afterFailure).toMatchObject({ text: 'Second', isInFile: false })
  expect(await readFile(path, 'utf8')).toBe('Second')
  expect(app.shown().isInFile).toBe(true)
})

test('a deleted file is written again; without its folder the Save dialog opens', async () => {
  // Arrange
  const app = await startApp()
  const folder = app.path('Trip')
  await mkdir(folder)
  const path = join(folder, 'Plan.md')
  await writeFile(path, 'First')
  app.chooseToOpen(path)
  await app.noteFiles.open()

  // Act
  await rm(path)
  await app.noteFiles.save()
  const writtenAgain = await readFile(path, 'utf8')
  await rm(folder, { recursive: true })
  app.chooseToSave(app.path('Plan 2.md'))
  await app.noteFiles.save()

  // Assert
  expect(writtenAgain).toBe('First')
  expect(await readFile(app.path('Plan 2.md'), 'utf8')).toBe('First')
  expect(app.shown().file).toBe('Plan 2.md')
})

test('a file belongs to one category: saving another note there takes it over', async () => {
  // Arrange
  const app = await startApp('Buy milk')
  const path = app.path('Plan.md')
  await writeFile(path, 'First')
  app.chooseToOpen(path)
  await app.noteFiles.open()
  await app.select(general)
  app.chooseToSave(path)

  // Act
  await app.noteFiles.saveAs()

  // Assert
  expect(app.shown()).toMatchObject({ name: 'General', file: 'Plan.md' })
  await app.select(general)
  app.chooseToOpen(path)
  await app.noteFiles.open()
  expect(app.shown().name).toBe('General')
})

test('names that are taken, long or empty still make a category, and deleting it leaves the file', async () => {
  // Arrange
  const app = await startApp()
  const files = ['Work.md', `${'a'.repeat(40)}.txt`, ' .md']
  for (const name of files) {
    await writeFile(app.path(name), 'Text')
    app.chooseToOpen(app.path(name))

    // Act
    await app.noteFiles.open()
  }
  const names = app.categoryNames()
  await app.deleteSelected()

  // Assert
  expect(names).toEqual([
    'General',
    'Work',
    'Work 2',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'File',
  ])
  expect(app.categoryNames()).not.toContain('File')
  expect(await readFile(app.path(' .md'), 'utf8')).toBe('Text')
})

test('a second request while a dialog is open is dropped', async () => {
  // Arrange
  const app = await startApp('Buy milk')
  let answer: (result: { canceled: boolean; filePath: string }) => void = () =>
    undefined
  app.dialogs.showSaveDialog.mockImplementationOnce(
    async () =>
      new Promise((resolve) => {
        answer = resolve
      }),
  )
  const first = app.noteFiles.save()
  await vi.waitFor(() =>
    expect(app.dialogs.showSaveDialog).toHaveBeenCalledOnce(),
  )

  // Act
  await app.noteFiles.save()
  answer({ canceled: true, filePath: '' })
  await first

  // Assert
  expect(app.dialogs.showSaveDialog).toHaveBeenCalledOnce()
})
