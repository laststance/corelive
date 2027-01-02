/**
 * Opens text files as notes and writes notes to files.
 *
 * {@link createOfflineEditor} makes one instance; the File menu calls {@link NoteFiles.open},
 * {@link NoteFiles.save} and {@link NoteFiles.saveAs}. The note itself always stays in the
 * device workspace, so a failed or interrupted write never costs writing.
 *
 * @module NoteFiles
 */
import { createHash, randomUUID } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, join, parse } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import type {
  NoteFile,
  OfflineWorkspaceView,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import type { BrowserWindow, Dialog, MessageBoxOptions } from 'electron'

import { getDraftInputLimit } from '../../renderer/editor/draftInputLimit'

import type { OfflineEditorController } from './OfflineEditorController'
import type { FlushAnswer } from './OfflineEditorIPC'
import { replaceFile } from './replaceFile'

const TEXT_FILTERS = [
  { name: 'Text', extensions: ['md', 'markdown', 'txt', 'text'] },
  { name: 'All Files', extensions: ['*'] },
]
const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])
/** How long quitting waits for a file, the same as for the editor's own writing. */
const QUIT_WAIT_LIMIT_MS = 15_000
/** The longest note, in JavaScript string length. */
const NOTE_LIMIT = getDraftInputLimit({ revision: 0, rows: [] })
/** UTF-8 needs at most three bytes per UTF-16 unit; CRLF line ends and the mark come on top. */
const FILE_SIZE_LIMIT = NOTE_LIMIT * 4 + UTF8_BOM.length

/** Far above any note: notes that were merged can be longer than {@link NOTE_LIMIT}. */
const COMPARE_SIZE_LIMIT = 64 * 1024 * 1024

type FileFormat = Pick<NoteFile, 'crlf' | 'bom'>

/** The selected note after everything typed so far was saved. */
interface SavedNote {
  generation: number
  categories: OfflineWorkspaceView['categories']
  category: OfflineWorkspaceView['categories'][number]
  text: string
  revision: number
}

/** What {@link NoteFiles} needs from the app; tests replace the dialogs and keep real files. */
interface NoteFilesDeps {
  controller: Pick<OfflineEditorController, 'getSnapshot' | 'command' | 'draft'>
  /** Saves what is still only in the window while the writer goes on typing, and tells which note was open. */
  flush: (generation: number) => Promise<FlushAnswer>
  dialogs: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog' | 'showMessageBox'>
  /** The window that dialogs belong to; null before LiveEditor was ever opened. */
  getEditorWindow: () => BrowserWindow | null
  /** Shows LiveEditor with the note of an opened file. */
  showOpened: () => void
  documentsDirectory: () => string
}

/**
 * Reads a file's bytes as text.
 * @param bytes - The whole file.
 * @returns
 * - UTF-8 text: the text with LF line ends, and the format to keep when saving
 * - Another encoding, or a file with a NUL character: null
 * @example decodeText(Buffer.from('a\r\nb')) // => { text: 'a\nb', format: { crlf: true, bom: false } }
 */
function decodeText(
  bytes: Buffer,
): { text: string; format: FileFormat } | null {
  // NUL is valid UTF-8, but only binary and UTF-16 files have it.
  if (bytes.includes(0)) return null
  let raw: string
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
  return {
    text: raw.replace(/\r\n?/g, '\n'),
    format: {
      // Only when every line ends so; a CR or an LF alone makes it a mixed file.
      crlf: raw.includes('\r\n') && !/(?:^|[^\r])\n|\r(?!\n)/.test(raw),
      bom: bytes.subarray(0, UTF8_BOM.length).equals(UTF8_BOM),
    },
  }
}

/**
 * Turns a note into the bytes of its file.
 * @param text - The note, with LF line ends.
 * @param format - The line ends and mark the file had.
 * @returns The bytes to write; no last line end is added or removed.
 * @example encodeText('a\nb', { crlf: true, bom: false }) // => bytes of 'a\r\nb'
 */
function encodeText(text: string, format: FileFormat): Buffer {
  const body = Buffer.from(format.crlf ? text.replaceAll('\n', '\r\n') : text)
  return format.bom ? Buffer.concat([UTF8_BOM, body]) : body
}

/** Identifies a file's content.
 * @example hashOf(bytes) === file.hash
 */
function hashOf(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Identifies what a file holds now, without loading one that no note can have written.
 * @param path - A file that may have changed since CoreLive wrote it.
 * @returns
 * - A file up to {@link COMPARE_SIZE_LIMIT}: its hash
 * - A larger one: an empty text, which equals no hash, so it counts as changed
 * @throws The file system's error, for example when the file is gone.
 * @example if ((await hashOnDisk(file.path)) !== file.hash) ask()
 */
async function hashOnDisk(path: string): Promise<string> {
  const { size, mtimeMs } = await stat(path)
  // No note can have written it, so only another change has to be noticed.
  if (size > COMPARE_SIZE_LIMIT) return `large:${size}:${mtimeMs}`
  return hashOf(await readFile(path))
}

/** Tells whether two paths are one file, also through a symbolic link or a second name (hard link).
 * A file that does not exist is its path.
 * @example (await identityOf(link)) === (await identityOf(target)) // => true
 */
async function identityOf(path: string): Promise<string> {
  try {
    const { dev, ino, nlink, size } = await stat(path, { bigint: true })
    // FAT drives give all empty files the same number; they know no second names.
    return size === 0n && nlink === 1n ? await realpath(path) : `${dev}:${ino}`
  } catch {
    return path
  }
}

/** Orders the formats of the Save dialog. macOS takes the first one, and would change a `.txt` name to `.md`.
 * @param path - The file the note has now, or nothing for a new one.
 * @example saveFilters('/Users/me/plan.txt')[0] // => { name: 'Plain Text', extensions: ['txt'] }
 */
function saveFilters(path?: string): { name: string; extensions: string[] }[] {
  const extension = path === undefined ? 'md' : parse(path).ext.slice(1)
  const formats = [
    { name: 'Markdown', extensions: ['md'] },
    { name: 'Plain Text', extensions: ['txt'] },
  ]
  const known = formats.find(({ extensions }) => extensions.includes(extension))
  const all = { name: 'All Files', extensions: ['*'] }
  return known
    ? [known, ...formats.filter((format) => format !== known), all]
    : [all, ...formats]
}

/** Whether a file system error says that nothing is at the path.
 * @example if (isMissing(error)) return null
 */
function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  )
}

/** Says that nothing is there; a file that cannot be read stays an error.
 * @example await hashOnDisk(path).catch(nullIfMissing)
 */
function nullIfMissing(error: unknown): null {
  if (isMissing(error)) return null
  throw error
}

/** Opens and saves the files that notes are linked to, one request at a time. */
export class NoteFiles {
  /** A second Command+S while a dialog is open must not start another one. */
  private isBusy = false
  /** A save runs, so another Command+S is about newer text and not about a dialog of Open File. */
  private isSaving = false
  /** Notes whose Command+S was pressed again during a save; their files need the newer text too. */
  private readonly repeated = new Set<string>()
  /** Such presses whose note the window has not named yet. */
  private readonly asked = new Set<Promise<void>>()
  /** A dialog waits for the writer, so nothing is being written. */
  private isDialogOpen = false

  constructor(private readonly deps: NoteFilesDeps) {}

  /**
   * Lets the writer choose a text file and shows it as a note.
   * @example await noteFiles.open()
   */
  async open(): Promise<void> {
    return this.run(async () => {
      const note = await this.readNote()
      if (!note) return
      const chosen = await this.ask(async (window) => {
        const options = {
          title: 'Open File',
          properties: ['openFile' as const],
          filters: TEXT_FILTERS,
        }
        return window
          ? this.deps.dialogs.showOpenDialog(window, options)
          : this.deps.dialogs.showOpenDialog(options)
      })
      const path = chosen?.filePaths[0]
      if (!chosen || chosen.canceled || path === undefined) return
      const all = await this.categoriesLinkedTo(path, note.categories, {
        withRemoved: true,
      })
      const linked = all.find((category) => !category.removed)
      // Nothing to read, and a note that grew past the limit for new files opens again.
      const isAsSaved =
        linked?.file &&
        (await hashOnDisk(path).catch(() => null)) === linked.file.hash
      const opened = isAsSaved ? null : await this.readText(path)
      if (!isAsSaved && !opened) return
      const isShown = linked?.file
        ? await this.openLinked(note, linked.id, linked.file, opened)
        : opened !== null &&
          (await this.send(note.generation, {
            type: 'fileOpened',
            commandId: randomUUID(),
            categoryId: randomUUID(),
            name: parse(path).name,
            text: opened.text,
            file: opened.file,
            // One that was removed on the Dashboard can still have this file; one file has one note.
            unlinkedCategoryIds: all.map((category) => category.id),
          }))
      // A file that could not be opened leaves the window as it is, with its message.
      if (isShown) this.deps.showOpened()
    })
  }

  /**
   * Writes the selected note to its file, or asks for one when it has none.
   * @example await noteFiles.save()
   */
  async save(): Promise<void> {
    if (!this.isSaving)
      return this.saveWith(async (note) => this.writeLinked(note))
    const now = this.deps.controller.getSnapshot()
    if (now.phase !== 'ready') return
    const asking = this.deps
      .flush(now.generation)
      .then(
        ({ openNoteId }) =>
          void this.repeated.add(
            openNoteId ?? now.workspace.selectedCategoryId,
          ),
      )
      .finally(() => this.asked.delete(asking))
    this.asked.add(asking)
    return asking
  }

  /** Saves a note, then once more each note whose Command+S was pressed again meanwhile.
   * @param write - Writes the first note; the later ones already know how.
   * @example return this.saveWith(async (note) => this.writeAs(note))
   */
  private async saveWith(
    write: (note: SavedNote) => Promise<boolean>,
  ): Promise<void> {
    return this.run(async () => {
      this.isSaving = true
      try {
        const note = await this.readNote()
        // A cancelled or failed save answers the second press too; asking again would only repeat the dialog.
        if (note && !(await write(note))) this.repeated.delete(note.category.id)
        while (this.repeated.size > 0 || this.asked.size > 0) {
          // Nothing else may begin before the window has named the note, or the press would be forgotten.
          await Promise.allSettled(this.asked)
          for (const categoryId of this.repeated) {
            this.repeated.delete(categoryId)
            const newer = await this.readNote(categoryId)
            if (newer && !(await this.writeLinked(newer)))
              this.repeated.delete(categoryId)
          }
        }
      } finally {
        this.isSaving = false
        this.repeated.clear()
      }
    })
  }

  /** Writes a note to the file it is linked to; without one, or without its folder, the writer chooses.
   * @returns Whether the note's text is in the file now.
   * @example const isWritten = await this.writeLinked(note)
   */
  private async writeLinked(note: SavedNote): Promise<boolean> {
    const { file } = note.category
    if (!file) return this.writeAs(note)
    let onDisk: string | null = null
    try {
      onDisk = await hashOnDisk(file.path)
    } catch (error) {
      // A file that cannot be compared must not be overwritten blindly.
      if (!isMissing(error)) return this.reportUnsaved(file.path, error)
    }
    const isChangedElsewhere =
      onDisk !== null &&
      onDisk !== file.hash &&
      // Already this note's text: an earlier save was written, but the link was not stored.
      onDisk !== hashOf(encodeText(note.text, file))
    if (isChangedElsewhere) {
      const answer = await this.choose({
        type: 'warning',
        message: `“${basename(file.path)}” was changed by another app.`,
        detail:
          'Replacing it overwrites that change. Loading it replaces this note; the note’s text stays under Details → Recovery copies.',
        buttons: ['Replace the File', 'Load the File', 'Cancel'],
        defaultId: 2,
        cancelId: 2,
      })
      if (answer === 2) return false
      if (answer === 1) {
        const opened = await this.readText(file.path)
        const isLoaded =
          opened !== null &&
          (await this.send(note.generation, {
            type: 'fileLoaded',
            commandId: randomUUID(),
            categoryId: note.category.id,
            text: opened.text,
            file: opened.file,
          }))
        // The writer can have pressed Command+S over Details, which would hide the new text.
        if (isLoaded) this.deps.showOpened()
        return false
      }
    }
    return this.write(note, file.path, file, { compared: onDisk })
  }

  /**
   * Asks for a file, writes the selected note to it and links the two.
   * @example await noteFiles.saveAs()
   */
  async saveAs(): Promise<void> {
    return this.saveWith(async (note) => this.writeAs(note))
  }

  /** Shows the category a file already belongs to, with the newest text the writer wants.
   * @param opened - What the file holds, or null when that is what CoreLive wrote.
   * @returns Whether the note is shown now.
   * @example await this.openLinked(note, linked.id, linked.file, opened)
   */
  private async openLinked(
    note: SavedNote,
    categoryId: string,
    linkedFile: NoteFile,
    opened: { text: string; file: Omit<NoteFile, 'savedRevision'> } | null,
  ): Promise<boolean> {
    const select: WorkspaceCommand = {
      type: 'select',
      commandId: randomUUID(),
      categoryId,
    }
    if (!opened || opened.file.hash === linkedFile.hash) {
      return this.send(note.generation, select)
    }
    const { draft } = await this.deps.controller.draft(
      note.generation,
      categoryId,
    )
    // Both sides changed, so only the writer can say which text to keep.
    const keepsNote =
      draft.revision !== linkedFile.savedRevision &&
      (await this.choose({
        type: 'question',
        message: `“${basename(opened.file.path)}” and its note are different.`,
        detail:
          'Loading the file replaces the note; the note’s text stays under Details → Recovery copies.',
        buttons: ['Load the File', 'Keep My Text'],
        defaultId: 1,
        cancelId: 1,
      })) === 1
    return this.send(
      note.generation,
      keepsNote
        ? select
        : {
            type: 'fileLoaded',
            commandId: randomUUID(),
            categoryId,
            text: opened.text,
            file: opened.file,
          },
    )
  }

  /** Asks where to save, then writes there.
   * @returns Whether the note's text is in the chosen file now.
   * @example const isWritten = await this.writeAs(note)
   */
  private async writeAs(note: SavedNote): Promise<boolean> {
    const { file, name } = note.category
    const chosen = await this.ask(async (window) => {
      const options = {
        title: 'Save to File',
        defaultPath:
          file?.path ??
          join(
            this.deps.documentsDirectory(),
            // A slash or colon would change the folder or be refused by the Finder.
            `${name.replace(/[/:]/g, '-')}.md`,
          ),
        filters: saveFilters(file?.path),
      }
      return window
        ? this.deps.dialogs.showSaveDialog(window, options)
        : this.deps.dialogs.showSaveDialog(options)
    })
    if (!chosen || chosen.canceled || !chosen.filePath) return false
    // The same file keeps its line ends and mark, also when it is chosen through a symbolic link.
    const isSameFile =
      file !== null &&
      (await identityOf(file.path)) === (await identityOf(chosen.filePath))
    return this.write(
      note,
      chosen.filePath,
      isSameFile ? file : { crlf: false, bom: false },
    )
  }

  /** Writes a note's exact text and links it to the file, or says why it could not.
   * @param options.compared - The content the note was compared with (null: no file); without it the
   * writer has chosen the file in the Save dialog, which asks by itself.
   * @returns Whether both are done.
   * @example const isWritten = await this.write(note, file.path, file, { compared: onDisk })
   */
  private async write(
    note: SavedNote,
    path: string,
    format: FileFormat,
    { compared }: { compared?: string | null } = {},
  ): Promise<boolean> {
    try {
      const outcome = await this.replaceAndLink(note, path, format, compared)
      // Another app saved in the meantime. The writer decides, unless they just chose this file.
      if (outcome === 'changed')
        return await (compared === undefined
          ? this.write(note, path, format)
          : this.writeLinked(note))
      return outcome === 'saved' || (await this.reportForgotten())
    } catch (error) {
      // The linked file is gone with its folder.
      if (compared !== undefined && isMissing(error)) return this.writeAs(note)
      return this.reportUnsaved(path, error)
    }
  }

  /** Writes the file and links the note to it, without a dialog.
   * @returns What came of it; a file that cannot be written throws.
   * @example await this.replaceAndLink(note, path, format, onDisk) // => 'saved'
   */
  private async replaceAndLink(
    note: SavedNote,
    path: string,
    { crlf, bom }: FileFormat,
    compared: string | null | undefined,
  ): Promise<'saved' | 'changed' | 'forgotten'> {
    const bytes = encodeText(note.text, { crlf, bom })
    const others = await this.categoriesLinkedTo(path, note.categories, {
      withRemoved: true,
    })
    const isReplaced = await replaceFile(
      path,
      bytes,
      async () =>
        compared === undefined ||
        (await hashOnDisk(path).catch(nullIfMissing)) === compared,
    )
    if (!isReplaced) return 'changed'
    const result = await this.deps.controller.command(note.generation, {
      type: 'fileSaved',
      commandId: randomUUID(),
      categoryId: note.category.id,
      file: {
        path,
        hash: hashOf(bytes),
        crlf,
        bom,
        savedRevision: note.revision,
      },
      unlinkedCategoryIds: others
        .map((category) => category.id)
        .filter((id) => id !== note.category.id),
    })
    return result.ok ? 'saved' : 'forgotten'
  }

  /** Waits until a save that was asked for is in its file and remembered; `main.ts` calls it before quitting.
   * An open dialog ends the wait, because its answer is the writer's. So does a volume that does not answer.
   * @example await noteFiles.whenWritten()
   */
  async whenWritten(): Promise<void> {
    const deadline = Date.now() + QUIT_WAIT_LIMIT_MS
    while (this.isSaving && !this.isDialogOpen && Date.now() < deadline)
      await delay(20)
  }

  /** Says why a file could not be written; the note and its link stay as they were.
   * @returns False, because the file does not have the note's text.
   * @example return this.reportUnsaved(path, error)
   */
  private async reportUnsaved(path: string, error: unknown): Promise<false> {
    await this.choose({
      type: 'error',
      message: `Could not save “${basename(path)}”.`,
      detail: `${error instanceof Error ? error.message : String(error)}\n\nYour writing is still in CoreLive.`,
      buttons: ['OK'],
    })
    return false
  }

  /** Reads a file the writer chose, or tells them why it cannot be a note.
   * @example const opened = await this.readText(path)
   */
  private async readText(path: string): Promise<{
    text: string
    file: Omit<NoteFile, 'savedRevision'>
  } | null> {
    const name = basename(path)
    const refuse = async (message: string, detail?: string): Promise<null> => {
      await this.choose({ type: 'error', message, detail, buttons: ['OK'] })
      return null
    }
    const tooLong = `“${name}” is too long for LiveEditor.`
    const limit = `A note holds up to ${NOTE_LIMIT.toLocaleString('en-US')} characters.`
    try {
      // Checked before reading, so a huge file is never loaded.
      if ((await stat(path)).size > FILE_SIZE_LIMIT)
        return await refuse(tooLong, limit)
      const bytes = await readFile(path)
      const decoded = decodeText(bytes)
      if (!decoded)
        return await refuse(
          `“${name}” is not a text file CoreLive can read.`,
          'CoreLive reads UTF-8 text.',
        )
      if (decoded.text.length > NOTE_LIMIT) return await refuse(tooLong, limit)
      return {
        text: decoded.text,
        file: { path, hash: hashOf(bytes), ...decoded.format },
      }
    } catch (error) {
      return refuse(
        `Could not open “${name}”.`,
        error instanceof Error ? error.message : String(error),
      )
    }
  }

  /** Finds the categories linked to the same file, also through a symbolic link or a second name.
   * @param withRemoved - Also those that were removed on the Dashboard.
   * @example const [linked] = await this.categoriesLinkedTo(path, categories)
   */
  private async categoriesLinkedTo(
    path: string,
    categories: SavedNote['categories'],
    { withRemoved = false } = {},
  ): Promise<SavedNote['categories']> {
    const target = await identityOf(path)
    const matches = await Promise.all(
      categories.map(
        async (category) =>
          (withRemoved || !category.removed) &&
          !category.historical &&
          category.file !== null &&
          (await identityOf(category.file.path)) === target,
      ),
    )
    return categories.filter((_, index) => matches[index])
  }

  /** Saves what is still only in the window, then reads one note.
   * @param categoryId - The note's category; without it, the one that was open when the window got the request. The
   * writer means the note on screen now, also when this file does not know of their last choice yet.
   * @returns Null when the workspace is not ready or the writing could not be saved; the editor shows that itself.
   * @example const note = await this.readNote()
   */
  private async readNote(categoryId?: string): Promise<SavedNote | null> {
    const before = this.deps.controller.getSnapshot()
    if (before.phase !== 'ready') return null
    const { saved, openNoteId } = await this.deps.flush(before.generation)
    const id = categoryId ?? openNoteId ?? before.workspace.selectedCategoryId
    const current = this.deps.controller.getSnapshot()
    if (!saved || current.phase !== 'ready') return null
    const { workspace, generation } = current
    const category = workspace.categories.find((entry) => entry.id === id)
    if (!category) return null
    // The writer can have gone to another note since Command+S.
    const { categoryId: noteId, draft } =
      id === workspace.selectedCategoryId
        ? { categoryId: id, draft: workspace.draft }
        : await this.deps.controller.draft(generation, id)
    // A category deleted a moment ago answers with the note that took over, which is not this file's.
    if (noteId !== id) return null
    return {
      generation,
      categories: workspace.categories,
      category,
      text: draft.rows.map((row) => row.text).join('\n'),
      revision: draft.revision,
    }
  }

  /** Commits one change to the workspace; a refusal here is a storage problem the writer has to know.
   * @returns Whether the change is stored.
   * @example await this.send(note.generation, command)
   */
  private async send(
    generation: number,
    command: WorkspaceCommand,
  ): Promise<boolean> {
    const result = await this.deps.controller.command(generation, command)
    return result.ok || this.reportForgotten()
  }

  /** Tells the writer that the link between a note and its file could not be stored.
   * @returns False, because the change is not stored.
   * @example return this.reportForgotten()
   */
  private async reportForgotten(): Promise<false> {
    await this.choose({
      type: 'error',
      message: 'CoreLive could not remember this file.',
      detail: 'Your writing is still in CoreLive. Try again.',
      buttons: ['OK'],
    })
    return false
  }

  /** Shows a message and returns the pressed button's position; a message that nobody answered counts as Cancel.
   * @example const answer = await this.choose({ message, buttons: ['OK'] })
   */
  private async choose(options: MessageBoxOptions): Promise<number> {
    const answer = await this.ask(async (window) =>
      window
        ? this.deps.dialogs.showMessageBox(window, options)
        : this.deps.dialogs.showMessageBox(options),
    )
    return answer?.response ?? options.cancelId ?? 0
  }

  /** Opens a dialog on the LiveEditor window when it is on screen, so the two stay together.
   * @returns
   * - The writer's answer
   * - The window went away under its dialog: null, because then nobody answered
   * @example await this.ask((window) => dialog.showOpenDialog(window, options))
   */
  private async ask<Answer>(
    show: (window: BrowserWindow | null) => Promise<Answer>,
  ): Promise<Answer | null> {
    const window = this.deps.getEditorWindow()
    const owner =
      window && !window.isDestroyed() && window.isVisible() ? window : null
    let isClosing = false
    const noteClosing = (): void => {
      isClosing = true
    }
    // Quitting ends the dialog first and destroys the window later, so its answer can arrive in between.
    owner?.once('close', noteClosing)
    this.isDialogOpen = true
    const answer = await show(owner).finally(() => {
      this.isDialogOpen = false
      owner?.removeListener('close', noteClosing)
    })
    // Hiding or closing the window ends its dialog, and Electron reports that like a pressed Save.
    const isGone =
      owner && (isClosing || owner.isDestroyed() || !owner.isVisible())
    return isGone ? null : answer
  }

  /** Runs one request; another one that arrives meanwhile is dropped.
   * @example return this.run(async () => { ... })
   */
  private async run(request: () => Promise<void>): Promise<void> {
    if (this.isBusy) return
    this.isBusy = true
    try {
      await request()
    } finally {
      this.isBusy = false
    }
  }
}
