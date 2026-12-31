import { open, readlink, rm, stat, type FileHandle } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'

/**
 * Writes a user's file so that a full disk cannot destroy what it held.
 *
 * `writeFile` empties a file first, so a write that fails leaves nothing. Here the text that needs new
 * room goes in first: when there is none, nothing old was touched yet. The file itself stays, with its
 * owner, permissions, Finder tags, dates and other names. A copy beside it would need all of these again,
 * and access to the folder.
 * {@link NoteFiles} calls it for every save.
 * @param path - Where to write. A symbolic link stays, and its target is written.
 * @param bytes - The whole new content.
 * @param isUnchanged - Asked right before the old content goes.
 * @returns
 * - The file holds the new content: true
 * - `isUnchanged` said no, or another app put its own file there meanwhile, which is left alone: false
 * @throws The file system's error. The old content is back, unless the volume itself went away.
 * @example await replaceFile('/Users/me/plan.md', Buffer.from('Plan'), async () => true) // => true
 */
export async function replaceFile(
  path: string,
  bytes: Buffer,
  isUnchanged: () => Promise<boolean>,
): Promise<boolean> {
  const file = await open(path, 'r+').catch((error: unknown) => {
    if (hasCode(error, 'ENOENT')) return null
    throw error
  })
  if (file === null) return createFile(path, bytes, isUnchanged)
  try {
    const { size } = await file.stat()
    const head = Buffer.alloc(Math.min(size, bytes.length))
    await readAll(file, head)
    // As late as possible, so that little time is left for another app.
    if (!(await isUnchanged())) return false
    // Many apps save by moving the old file away; this one is then a backup that nobody opens.
    if (!(await isStillAt(path, file))) return false
    try {
      await writeAll(file, bytes.subarray(head.length), head.length)
      await writeAll(file, bytes.subarray(0, head.length), 0)
      // Everything new is on the disk before the rest of a longer old text is cut off.
      await file.sync()
      await file.truncate(bytes.length)
    } catch (error) {
      // The blocks of the old text belong to this file already, so it fits also on a full disk.
      await writeAll(file, head, 0).catch(() => undefined)
      await file.truncate(size).catch(() => undefined)
      throw error
    }
    return await isStillAt(path, file)
  } finally {
    await file.close()
  }
}

/** Writes a file that is not there yet, and leaves no half of one behind.
 * @example await createFile('/Users/me/new.md', bytes, async () => true) // => true
 */
async function createFile(
  path: string,
  bytes: Buffer,
  isUnchanged: () => Promise<boolean>,
): Promise<boolean> {
  const target = await missingTarget(path)
  const file = await open(target, 'wx').catch((error: unknown) => {
    if (hasCode(error, 'EEXIST')) return null
    throw error
  })
  // Another app made the file a moment ago, so it has something to compare now.
  if (file === null) return replaceFile(path, bytes, isUnchanged)
  try {
    await writeAll(file, bytes, 0)
    await file.sync()
    // A link can lead elsewhere by now, and the note keeps the link.
    return await isStillAt(path, file)
  } catch (error) {
    // Another app can have put its own file there meanwhile.
    if (await isStillAt(target, file)) await rm(target, { force: true })
    throw error
  } finally {
    await file.close()
  }
}

/** Follows symbolic links to the place where a file is missing, so a link stays and gets its target back.
 * @returns The path itself when it is no link.
 * @example await missingTarget('/Users/me/shortcut.md') // => '/Users/me/plan.md'
 */
async function missingTarget(path: string): Promise<string> {
  const to = await readlink(path).catch(() => null)
  if (to === null) return path
  // Joined as it is: `folder/..` leads elsewhere when the folder is a link, and only macOS knows where.
  return missingTarget(isAbsolute(to) ? to : `${dirname(path)}/${to}`)
}

/** Whether the path still leads to the file that is open.
 * @example if (!(await isStillAt(path, file))) return false
 */
async function isStillAt(path: string, file: FileHandle): Promise<boolean> {
  const opened = await file.stat()
  const now = await stat(path).catch(() => null)
  return now?.dev === opened.dev && now.ino === opened.ino
}

/** Fills the buffer from the start of the file.
 * @example await readAll(file, Buffer.alloc(12))
 */
async function readAll(file: FileHandle, into: Buffer): Promise<void> {
  let done = 0
  while (done < into.length) {
    const { bytesRead } = await file.read(into, done, into.length - done, done)
    if (bytesRead === 0) return
    done += bytesRead
  }
}

/** Writes all of the bytes at a place in the file; one `write` can stop halfway without an error.
 * @example await writeAll(file, Buffer.from('Plan'), 0)
 */
async function writeAll(
  file: FileHandle,
  bytes: Buffer,
  at: number,
): Promise<void> {
  let done = 0
  while (done < bytes.length)
    done += (await file.write(bytes, done, bytes.length - done, at + done))
      .bytesWritten
}

/** Whether a file system error has this code.
 * @example if (hasCode(error, 'ENOENT')) return null
 */
function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}
