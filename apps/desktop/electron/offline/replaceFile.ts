import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  access,
  constants,
  lstat,
  open,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

/**
 * Writes a user's file so that a failure cannot destroy what it held.
 *
 * Writing into a file empties it first: on a full disk or a lost volume the old text would be gone.
 * So the new text goes into a copy beside it, and the copy takes its place in one step.
 * {@link NoteFiles} calls it for every save.
 * @param path - Where to write. A symbolic link stays, and its target is written.
 * @param bytes - The whole new content.
 * @param isUnchanged - Asked right before the old content goes.
 * @returns
 * - The file holds the new content: true
 * - `isUnchanged` said no, and nothing was written: false
 * @throws The file system's error. The old content is still there, except when a file that cannot be
 * copied (a folder without write access, a file with hard links) also refuses to take it back.
 * @example await replaceFile('/Users/me/plan.md', Buffer.from('Plan'), async () => true) // => true
 */
export async function replaceFile(
  path: string,
  bytes: Buffer,
  isUnchanged: () => Promise<boolean>,
): Promise<boolean> {
  const existing = await realpath(path).catch(() => null)
  if (existing === null) return createFile(path, bytes)
  // The copy could take the place of a file nobody may write.
  await access(existing, constants.W_OK)
  // Another name of the same file would keep the old text.
  const hasOtherNames = (await stat(existing)).nlink > 1
  const copy = join(dirname(existing), `.corelive-${randomUUID()}.tmp`)
  try {
    if (hasOtherNames || !(await copyWithAttributes(existing, copy)))
      return await overwriteFile(existing, bytes, isUnchanged)
    const file = await open(copy, 'r+')
    try {
      await file.truncate(0)
      await file.writeFile(bytes)
      await file.sync()
    } finally {
      await file.close()
    }
    if (!(await isUnchanged())) return false
    await rename(copy, existing)
    return true
  } finally {
    await rm(copy, { force: true })
  }
}

/** Writes a file that is not there yet, and leaves no half of one behind.
 * @example await createFile('/Users/me/new.md', bytes) // => true
 */
async function createFile(path: string, bytes: Buffer): Promise<boolean> {
  // A symbolic link whose target was deleted stays.
  const isLink = await lstat(path).then(
    () => true,
    () => false,
  )
  try {
    await writeFile(path, bytes)
    return true
  } catch (error) {
    if (!isLink) await rm(path, { force: true })
    throw error
  }
}

/** Copies a file with its permissions, access rules and Finder tags; `fs.copyFile` drops the tags.
 * @returns False when no copy can be made there, for example in a folder without write access.
 * @example await copyWithAttributes('/Users/me/plan.md', '/Users/me/.copy.tmp') // => true
 */
async function copyWithAttributes(from: string, to: string): Promise<boolean> {
  return promisify(execFile)('/bin/cp', ['-p', from, to]).then(
    () => true,
    () => false,
  )
}

/** Writes into the file itself and puts the old content back when that fails.
 * @example await overwriteFile('/Users/me/linked.md', bytes, async () => true) // => true
 */
async function overwriteFile(
  path: string,
  bytes: Buffer,
  isUnchanged: () => Promise<boolean>,
): Promise<boolean> {
  const old = await readFile(path)
  if (!(await isUnchanged())) return false
  try {
    await writeFile(path, bytes)
    return true
  } catch (error) {
    await writeFile(path, old).catch(() => undefined)
    throw error
  }
}
