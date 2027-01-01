/**
 * @fileoverview Opening text files as notes and saving notes to files, on real files and a real workspace.
 *
 * Value: protects=the file holds exactly what the writer wrote, and nothing another app or the writer wrote is
 * lost without a question; fails_when=a save drops the newest typing, changes the file's format, overwrites a
 * foreign change, or a file that is not text becomes a note; no_claim=the system dialogs, which are replaced by
 * answers here, and the menu keys, which the VM check covers.
 */
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import {
  chmod,
  link,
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
import type { FlushAnswer } from './OfflineEditorIPC'
import { replaceFile } from './replaceFile'
import { workspaceView } from './workspace-worker-protocol'
import { WorkspaceService } from './WorkspaceService'

// The real one, except where a test answers for another app that is faster.
vi.mock(import('./replaceFile'), { spy: true })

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
  /** A switch that the editor has already begun when Command+S arrives. */
  let pendingSwitch: string | null = null
  /** The note that the window names, when this workspace does not know of the last choice yet. */
  let openNoteId: string | null = null
  /** The window fails to answer, once. */
  let isWindowBroken = false
  /** The window can need its time for an answer. */
  let windowAnswers = Promise.resolve()
  /** The window saves one thing after the other. */
  let saving: Promise<unknown> = Promise.resolve()
  const flush = async (): Promise<FlushAnswer> => {
    const shown = openNoteId
    const typed = unsaved
    unsaved = null
    const save = saving.then(async () => saveWindow(typed))
    saving = save
    await save
    if (isWindowBroken) {
      isWindowBroken = false
      throw new Error('The window is gone')
    }
    await windowAnswers
    return { saved: true, openNoteId: shown }
  }
  const saveWindow = async (typed: string | null): Promise<void> => {
    if (typed !== null)
      await execute({
        type: 'save',
        commandId: randomUUID(),
        categoryId: workspace.selectedCategoryId,
        baseRevision: workspace.draft.revision,
        rows: typed.split('\n').map((text) => ({ id: randomUUID(), text })),
      })
    const categoryId = pendingSwitch
    pendingSwitch = null
    if (categoryId)
      await execute({ type: 'select', commandId: randomUUID(), categoryId })
  }
  /** What the writer does while the note is read for the second save. */
  let actBeforeReading: (() => Promise<void>) | null = null
  /** Why the workspace refuses the next change, once. */
  let refusal: string | null = null
  const showOpened = vi.fn()
  /** What the writer does while the file is written. */
  let actWhileWriting: (() => Promise<void>) | null = null
  const noteFiles = new NoteFiles({
    controller: {
      getSnapshot: () =>
        ({
          phase: 'ready',
          generation: 1,
          workspace,
        }) as OfflineEditorSnapshot,
      command: async (generation, command) => {
        const act = actWhileWriting
        actWhileWriting = null
        await act?.()
        if (refusal !== null) {
          const reason = refusal
          refusal = null
          return { ok: false, reason }
        }
        await execute(command as Record<string, unknown>)
        return {
          ok: true,
          generation,
          revision: workspace.revision,
          workspace,
        }
      },
      draft: async (_generation, categoryId) => {
        await actBeforeReading?.()
        const { categoryMoves, drafts } = await workspaceFile.read()
        const noteId = categoryMoves[categoryId] ?? categoryId
        return { categoryId: noteId, draft: drafts[noteId]! }
      },
    },
    flush,
    dialogs: dialogs as unknown as Dialog,
    getEditorWindow: () => editorWindow as BrowserWindow | null,
    showOpened,
    documentsDirectory: () => directory,
  })
  return {
    noteFiles,
    dialogs,
    showOpened,
    refuseNext: (reason: string): void => {
      refusal = reason
    },
    path: (name: string) => join(directory, name),
    /** Types into the open note; only a save or an open brings it to the workspace. */
    type: (text: string): void => {
      unsaved = text
    },
    /** Shows another note; the editor saves the open one first. */
    select: async (categoryId: string): Promise<void> => {
      await flush()
      await execute({ type: 'select', commandId: randomUUID(), categoryId })
    },
    /** The writer has another note open, and only the window knows it. */
    openOnlyInWindow: (categoryId: string | null): void => {
      openNoteId = categoryId
    },
    breakWindow: (): void => {
      isWindowBroken = true
    },
    /** Lets the window answer late from now on.
     * @returns Lets the answers come.
     */
    holdWindow: (): (() => void) => {
      let letIn = (): void => undefined
      windowAnswers = new Promise((done) => (letIn = done))
      return letIn
    },
    /** The writer picks another note; it opens only after the next save. */
    startSwitchTo: (categoryId: string): void => {
      pendingSwitch = categoryId
    },
    /** Does this while a note that is not on screen is read. */
    whileReading: (act: () => Promise<void>): void => {
      actBeforeReading = act
    },
    /** Does this once the text is in the file, but before the save is over. */
    whileWriting: (act: () => Promise<void>): void => {
      actWhileWriting = act
    },
    remove: async (
      categoryId: string,
      { into }: { into: string },
    ): Promise<void> =>
      execute({
        type: 'categoryDelete',
        commandId: randomUUID(),
        categoryId,
        destinationId: into,
      }),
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
    /** The window goes away under this dialog; Electron then answers like a pressed Save or Open. */
    loseWindowDuring: (
      dialog: 'showOpenDialog' | 'showSaveDialog',
      path: string,
      how: 'hidden' | 'closed' | 'closing',
    ): void => {
      let isGone = false
      const window = Object.assign(new EventEmitter(), {
        isDestroyed: () => how === 'closed' && isGone,
        // While the app quits, the answer comes before the window is destroyed.
        isVisible: () => how === 'closing' || !isGone,
      })
      editorWindow = window
      dialogs[dialog].mockImplementationOnce(async () => {
        isGone = true
        if (how !== 'hidden') window.emit('close')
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
    /** Which category has which file. */
    files: () =>
      Object.fromEntries(
        workspace.categories.map(({ name, file }) => [
          name,
          file && basename(file.path),
        ]),
      ),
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
  { how: 'hidden' as const },
  { how: 'closed' as const },
  { how: 'closing' as const },
])(
  'when the window is $how under a dialog, no file is written and no note is opened',
  async ({ how }) => {
    // Arrange
    const app = await startApp('My note')
    const path = app.path('General.md')
    await writeFile(path, 'Do not lose this')

    // Act
    app.loseWindowDuring('showSaveDialog', path, how)
    await app.noteFiles.save()
    app.loseWindowDuring('showOpenDialog', path, how)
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

// Value: protects=text typed between two quick Command+S; fails_when=the second one is dropped because the first still runs; no_claim=none beyond protects.
test('Command+S pressed again while the first still saves brings the newer text to the file', async () => {
  // Arrange
  const app = await startApp('First')
  const path = app.path('Plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('Second')

  // Act
  const first = app.noteFiles.save()
  app.type('Third')
  await Promise.all([first, app.noteFiles.save()])

  // Assert
  expect(await readFile(path, 'utf8')).toBe('Third')
  expect(app.messages()).toEqual([])
})

// Value: protects=text typed while a slow disk writes the file; fails_when=the second Command+S is dropped, or saves the note that is open by then; no_claim=none beyond protects.
test('Command+S pressed while the file is written saves that note, also when the writer goes to another one', async () => {
  // Arrange
  const app = await startApp('First')
  const path = app.path('Plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('Second')
  app.whileWriting(async () => {
    app.type('Third')
    await app.noteFiles.save()
    await app.select(categoryUuid(2))
  })

  // Act
  await app.noteFiles.save()

  // Assert
  expect(await readFile(path, 'utf8')).toBe('Third')
  expect(app.files()).toEqual({ General: 'Plan.md', Work: null })
  expect(app.dialogs.showSaveDialog).toHaveBeenCalledOnce()
})

// Value: protects=the note the writer sees at Command+S; fails_when=the note they are switching to is saved instead; no_claim=none beyond protects.
test('Command+S during a switch to another note saves the one that was on screen', async () => {
  // Arrange
  const app = await startApp('First')
  const path = app.path('Plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('Second')
  app.startSwitchTo(categoryUuid(2))

  // Act
  await app.noteFiles.save()

  // Assert
  expect(await readFile(path, 'utf8')).toBe('Second')
  expect(app.files()).toEqual({ General: 'Plan.md', Work: null })
  expect(app.dialogs.showSaveDialog).toHaveBeenCalledOnce()
})

// Value: protects=the file that Command+S means right after another note was chosen; fails_when=the note before is saved, because only it is known here; no_claim=what the window answers, see DurableEditorStore.choice.test.ts.
test('Command+S right after a choice saves the chosen note, also while the save of another one runs', async () => {
  // Arrange: both notes have a file
  const app = await startApp('First')
  const general = app.path('General.md')
  const work = app.path('Work.md')
  app.chooseToSave(general)
  await app.noteFiles.save()
  await app.select(categoryUuid(2))
  app.type('Report')
  app.chooseToSave(work)
  await app.noteFiles.save()
  app.type('Report, page 2')
  await app.select(categoryUuid(1))

  // Act
  app.openOnlyInWindow(categoryUuid(2))
  await app.noteFiles.save()

  // Assert
  expect(await readFile(work, 'utf8')).toBe('Report, page 2')
  expect(await readFile(general, 'utf8')).toBe('First')

  // Act: the second Command+S comes while General is written, and means Work
  await app.select(categoryUuid(2))
  app.type('Report, page 3')
  await app.select(categoryUuid(1))
  app.type('Second')
  app.openOnlyInWindow(null)
  app.whileWriting(async () => {
    app.openOnlyInWindow(categoryUuid(2))
    await app.noteFiles.save()
  })
  await app.noteFiles.save()

  // Assert
  expect(await readFile(general, 'utf8')).toBe('Second')
  expect(await readFile(work, 'utf8')).toBe('Report, page 3')
})

// Value: protects=the newest text in the file; fails_when=the second Command+S is forgotten, because the first save ends and Open File begins before the window has answered; no_claim=the dialog of Open File.
test('a second Command+S is done also when its window answers after the first save has ended', async () => {
  // Arrange
  const app = await startApp('One')
  const path = app.path('Plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('Two')
  let letIn = (): void => undefined
  let second = Promise.resolve()
  app.whileWriting(async () => {
    app.type('Three')
    letIn = app.holdWindow()
    second = app.noteFiles.save()
  })

  // Act
  const first = app.noteFiles.save()
  await vi.waitFor(async () => expect(await readFile(path, 'utf8')).toBe('Two'))
  await new Promise((done) => setTimeout(done, 50))
  void app.noteFiles.open()
  letIn()
  await Promise.all([first, second])

  // Assert
  expect(await readFile(path, 'utf8')).toBe('Three')
})

// Value: protects=each Command+S after one that went wrong; fails_when=a window that fails to answer once leaves something behind, so that no later save works; no_claim=why a window would fail.
test('Command+S still works after the window has failed to answer one during a save', async () => {
  // Arrange
  const app = await startApp('One')
  const path = app.path('Plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('Two')
  app.whileWriting(async () => {
    app.breakWindow()
    await expect(app.noteFiles.save()).rejects.toThrow('The window is gone')
  })
  await app.noteFiles.save()
  app.type('Three')

  // Act
  await app.noteFiles.save()

  // Assert
  expect(await readFile(path, 'utf8')).toBe('Three')
})

// Value: protects=the file of a deleted category; fails_when=a save that was still waiting puts the note that took over into it; no_claim=none beyond protects.
test('a category deleted before its second save leaves its file as it is', async () => {
  // Arrange
  const app = await startApp('General notes')
  const path = app.path('Plan.md')
  await app.select(categoryUuid(2))
  app.type('First')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('Second')
  app.whileWriting(async () => {
    await app.noteFiles.save()
    await app.select(categoryUuid(1))
  })
  app.whileReading(async () =>
    app.remove(categoryUuid(2), { into: categoryUuid(1) }),
  )

  // Act
  await app.noteFiles.save()

  // Assert
  expect(await readFile(path, 'utf8')).toBe('Second')
  expect(app.messages()).toEqual([])
})

// Value: protects=a cancelled Save dialog; fails_when=a second Command+S opens it again; no_claim=none beyond protects.
test('pressing Command+S twice and cancelling asks only once', async () => {
  // Arrange
  const app = await startApp('First')
  app.dialogs.showSaveDialog.mockResolvedValue({ canceled: true })

  // Act
  await Promise.all([app.noteFiles.save(), app.noteFiles.save()])

  // Assert
  expect(app.dialogs.showSaveDialog).toHaveBeenCalledOnce()
})

// Value: protects=Command+S after a cancelled Open File; fails_when=a press from back then opens a second dialog; no_claim=none beyond protects.
test('Command+S during Open File does not come back at the next save', async () => {
  // Arrange
  const app = await startApp('First')
  app.dialogs.showOpenDialog.mockResolvedValue({
    canceled: true,
    filePaths: [],
  })
  app.dialogs.showSaveDialog.mockResolvedValue({ canceled: true })
  await Promise.all([app.noteFiles.open(), app.noteFiles.save()])

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.dialogs.showSaveDialog).toHaveBeenCalledOnce()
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

// Value: protects=loading a changed file into such a note; fails_when=the file is refused after the writer chose it; no_claim=none beyond protects.
test('a changed file can be loaded into the note of a category that was removed on the Dashboard', async () => {
  // Arrange
  const app = await startApp('Still mine')
  await app.removeOnDashboard(categoryUuid(1))
  app.chooseToSave(app.path('Mine.md'))
  await app.noteFiles.save()
  await writeFile(app.path('Mine.md'), 'From another app')
  app.press('Load the File')

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.messages()).toEqual(['“Mine.md” was changed by another app.'])
  expect(app.shown()).toMatchObject({
    text: 'From another app',
    isInFile: true,
  })
})

// Value: protects=one file for one note; fails_when=a removed category keeps the file that another note took over; no_claim=none beyond protects.
test('a file that another note takes over leaves the removed category', async () => {
  // Arrange
  const app = await startApp('Still mine')
  await app.removeOnDashboard(categoryUuid(1))
  app.chooseToSave(app.path('Plan.md'))
  await app.noteFiles.save()
  await app.select(categoryUuid(2))
  app.chooseToSave(app.path('Plan.md'))

  // Act
  await app.noteFiles.saveAs()

  // Assert
  expect(app.files()).toEqual({ General: null, Work: 'Plan.md' })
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

test('a file that another app saves while the question is open brings the question again', async () => {
  // Arrange
  const app = await startApp('My plan')
  const path = app.path('plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  await writeFile(path, 'Their first change')
  app.type('My plan, longer')
  app.dialogs.showMessageBox.mockImplementationOnce(async (options) => {
    await writeFile(path, 'Their second change')
    return { response: options.buttons!.indexOf('Replace the File') }
  })
  app.press('Cancel')

  // Act
  await app.noteFiles.save()

  // Assert
  expect(await readFile(path, 'utf8')).toBe('Their second change')
  expect(app.messages()).toEqual([
    '“plan.md” was changed by another app.',
    '“plan.md” was changed by another app.',
  ])
})

test('quitting waits until the file is written and its note remembers it', async () => {
  // Arrange
  const app = await startApp('My plan')
  app.chooseToSave(app.path('plan.md'))
  const order: string[] = []
  let quitting: Promise<unknown> = Promise.resolve()
  app.whileWriting(async () => {
    quitting = app.noteFiles.whenWritten().then(() => order.push('quit'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    order.push('written')
  })

  // Act
  await app.noteFiles.save()
  await quitting

  // Assert
  expect(order).toEqual(['written', 'quit'])
  expect(app.shown()).toMatchObject({ file: 'plan.md', isInFile: true })
})

test('opening the file of a category that was removed on the Dashboard gives the file one note', async () => {
  // Arrange
  const app = await startApp('My plan')
  await app.select(categoryUuid(2))
  app.type('Work plan')
  app.chooseToSave(app.path('work.md'))
  await app.noteFiles.save()
  await app.removeOnDashboard(categoryUuid(2))
  app.chooseToOpen(app.path('work.md'))

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.files()).toEqual({ General: null, Work: null, work: 'work.md' })
})

test('the second name of a file shows the note the file already has', async () => {
  // Arrange
  const app = await startApp('My plan')
  app.chooseToSave(app.path('plan.md'))
  await app.noteFiles.save()
  await link(app.path('plan.md'), app.path('same.md'))
  app.chooseToOpen(app.path('same.md'))

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.categoryNames()).toEqual(['General', 'Work'])
  expect(app.shown()).toMatchObject({ name: 'General', text: 'My plan' })
})

test('a note that grew past the limit for new files opens again from its own file', async () => {
  // Arrange — two notes of 30,000 characters became one.
  const app = await startApp('a'.repeat(60_000))
  app.chooseToSave(app.path('long.md'))
  await app.noteFiles.save()
  await app.select(categoryUuid(2))
  app.chooseToOpen(app.path('long.md'))

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.messages()).toEqual([])
  expect(app.shown()).toMatchObject({ name: 'General', file: 'long.md' })
})

test('a carriage return alone in a CRLF file makes its line ends LF', async () => {
  // Arrange
  const app = await startApp()
  await writeFile(app.path('mixed.txt'), 'one\r\ntwo\rthree')
  app.chooseToOpen(app.path('mixed.txt'))
  await app.noteFiles.open()

  // Act
  await app.noteFiles.save()

  // Assert
  expect(await readFile(app.path('mixed.txt'), 'utf8')).toBe('one\ntwo\nthree')
})

test('a link to a folder that is gone brings the Save dialog', async () => {
  // Arrange
  const app = await startApp('My plan')
  await mkdir(app.path('drive'))
  await writeFile(app.path('drive/plan.md'), '')
  await symlink(app.path('drive/plan.md'), app.path('plan.md'))
  app.chooseToSave(app.path('plan.md'))
  await app.noteFiles.save()
  await rm(app.path('drive'), { recursive: true })
  app.chooseToSave(app.path('copy.md'))

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.messages()).toEqual([])
  expect(await readFile(app.path('copy.md'), 'utf8')).toBe('My plan')
})

test('Save to File As… offers the kind of the file first', async () => {
  // Arrange
  const app = await startApp()
  await writeFile(app.path('plan.txt'), 'My plan')
  app.chooseToOpen(app.path('plan.txt'))
  await app.noteFiles.open()
  app.chooseToSave(app.path('copy.txt'))

  // Act
  await app.noteFiles.saveAs()

  // Assert
  expect(app.dialogs.showSaveDialog.mock.calls[0]![0].filters[0]).toEqual({
    name: 'Plain Text',
    extensions: ['txt'],
  })
})

test('a note of blank lines is kept when its file is loaded', async () => {
  // Arrange
  const app = await startApp('My plan')
  app.chooseToSave(app.path('plan.md'))
  await app.noteFiles.save()
  await writeFile(app.path('plan.md'), 'Their plan')
  app.type('\t\n\n')
  app.press('Load the File')

  // Act
  await app.noteFiles.save()

  // Assert
  expect(await app.preserved()).toEqual(['\t\n\n'])
})

test('quitting also waits for a save that is still comparing the file', async () => {
  // Arrange
  const app = await startApp('My plan')
  const path = app.path('plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  app.type('My plan, longer')

  // Act — Command+S, and Command+Q at once.
  const saving = app.noteFiles.save()
  await app.noteFiles.whenWritten()
  const atQuit = await readFile(path, 'utf8')
  await saving

  // Assert
  expect(atQuit).toBe('My plan, longer')
  expect(app.shown()).toMatchObject({ isInFile: true })
})

test('an open dialog does not keep CoreLive from quitting', async () => {
  // Arrange
  const app = await startApp('My plan')
  let answer = (): void => undefined
  const isAsked = new Promise<void>((asked) => {
    app.dialogs.showSaveDialog.mockImplementationOnce(async () => {
      asked()
      await new Promise<void>((resolve) => (answer = resolve))
      return { canceled: true, filePath: '' }
    })
  })
  const saving = app.noteFiles.save()
  await isAsked

  // Act
  await app.noteFiles.whenWritten()

  // Assert — it came back while the dialog was still open.
  expect(app.dialogs.showSaveDialog).toHaveBeenCalledOnce()
  answer()
  await saving
})

test('a removed category gives its file up also when it is opened through a link', async () => {
  // Arrange
  const app = await startApp('My plan')
  await app.select(categoryUuid(2))
  app.type('Work plan')
  app.chooseToSave(app.path('work.md'))
  await app.noteFiles.save()
  await app.removeOnDashboard(categoryUuid(2))
  await symlink(app.path('work.md'), app.path('shortcut.md'))
  app.chooseToOpen(app.path('shortcut.md'))

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.files()).toEqual({
    General: null,
    Work: null,
    shortcut: 'shortcut.md',
  })
})

test('a file too large for a note that changes twice brings the question twice', async () => {
  // Arrange
  const app = await startApp('My plan')
  const path = app.path('plan.md')
  app.chooseToSave(path)
  await app.noteFiles.save()
  await truncate(path, 70 * 1024 * 1024)
  app.type('My plan, longer')
  app.dialogs.showMessageBox.mockImplementationOnce(async (options) => {
    await truncate(path, 71 * 1024 * 1024)
    return { response: options.buttons!.indexOf('Replace the File') }
  })
  app.press('Cancel')

  // Act
  await app.noteFiles.save()

  // Assert
  expect((await stat(path)).size).toBe(71 * 1024 * 1024)
  expect(app.messages()).toHaveLength(2)
})

test('an empty file with two names has one note', async () => {
  // Arrange
  const app = await startApp('My plan')
  await writeFile(app.path('empty.md'), '')
  await link(app.path('empty.md'), app.path('same.md'))
  app.chooseToOpen(app.path('empty.md'))
  await app.noteFiles.open()
  app.chooseToOpen(app.path('same.md'))

  // Act
  await app.noteFiles.open()

  // Assert
  expect(app.categoryNames()).toEqual(['General', 'Work', 'empty'])
})

test('Save to File As… writes to the chosen file also when another app just swapped it', async () => {
  // Arrange — the note has a file of its own already.
  const app = await startApp('My plan')
  app.chooseToSave(app.path('plan.md'))
  await app.noteFiles.save()
  app.type('My plan, longer')
  app.chooseToSave(app.path('copy.md'))
  vi.mocked(replaceFile).mockResolvedValueOnce(false)

  // Act
  await app.noteFiles.saveAs()

  // Assert
  expect(await readFile(app.path('copy.md'), 'utf8')).toBe('My plan, longer')
  expect(await readFile(app.path('plan.md'), 'utf8')).toBe('My plan')
  expect(app.shown()).toMatchObject({ file: 'copy.md', isInFile: true })
})

test('LiveEditor shows the note of a file only when it was opened', async () => {
  // Arrange
  const app = await startApp('My plan')
  await writeFile(app.path('plan.md'), 'Their plan')
  app.chooseToOpen(app.path('plan.md'))
  app.refuseNext('storage-failed')

  // Act
  await app.noteFiles.open()
  const afterRefusal = app.showOpened.mock.calls.length
  app.chooseToOpen(app.path('plan.md'))
  await app.noteFiles.open()

  // Assert
  expect(app.messages()).toEqual(['CoreLive could not remember this file.'])
  expect(afterRefusal).toBe(0)
  expect(app.showOpened).toHaveBeenCalledOnce()
})

test('loading a changed file for Command+S shows its text, also over Details', async () => {
  // Arrange
  const app = await startApp('My plan')
  app.chooseToSave(app.path('plan.md'))
  await app.noteFiles.save()
  await writeFile(app.path('plan.md'), 'Their plan')
  app.press('Load the File')

  // Act
  await app.noteFiles.save()

  // Assert
  expect(app.shown()).toMatchObject({ text: 'Their plan' })
  expect(app.showOpened).toHaveBeenCalledOnce()
})
