/**
 * @fileoverview Replacing a user's file, on real files.
 *
 * Value: protects=the text a file held before a save that fails; fails_when=half of the new text or nothing is
 * left, or the file loses its permissions, its Finder tag, its creation date or its link; no_claim=a volume that
 * goes away, or a Mac that loses power, in the middle of a save.
 */
import { execFileSync } from 'node:child_process'
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test } from 'vitest'

import { replaceFile } from './replaceFile'

const folders: string[] = []

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map(async (folder) => {
      await chmod(folder, 0o755)
      await rm(folder, { recursive: true, force: true })
    }),
  )
})

/** Makes a folder with one file that holds "The old text".
 * @example const { folder, path } = await makeFile()
 */
async function makeFile() {
  const folder = await mkdtemp(join(tmpdir(), 'corelive-replace-'))
  folders.push(folder)
  const path = join(folder, 'plan.md')
  await writeFile(path, 'The old text')
  return { folder, path }
}

/** Writes 5,000 letters in a process of its own.
 * @param setUp - Code that runs there first.
 * @param limit - A shell command for the process, such as a limit.
 * @returns What came of it, or the code of the error.
 * @example inOwnProcess('/tmp/plan.md') // => 'written'
 */
function inOwnProcess(path: string, setUp = '', limit = 'true'): string {
  const module = new URL('./replaceFile.ts', import.meta.url).href
  const program = `
    ${setUp}
    const { replaceFile } = await import(${JSON.stringify(module)})
    await replaceFile(${JSON.stringify(path)}, Buffer.alloc(5000, 'n'), async () => true)
      .then((isWritten) => console.log(isWritten ? 'written' : 'not written'), (error) => console.log(error.code))
  `
  return execFileSync(
    '/bin/sh',
    [
      '-c',
      `${limit}; exec "$0" --input-type=module -e "$1"`,
      process.execPath,
      program,
    ],
    { encoding: 'utf8' },
  ).trim()
}

/** Writes in a process that may make no file longer than one block of 512 or 1,024 bytes.
 * The system then stops the write halfway with an error, like a disk that is full.
 * @example fillUp('/tmp/plan.md') // => 'EFBIG'
 */
const fillUp = (path: string, setUp = ''): string =>
  inOwnProcess(path, setUp, 'ulimit -f 1')

test('a longer text that does not fit leaves the old one', async () => {
  // Arrange
  const { folder, path } = await makeFile()

  // Act
  const outcome = fillUp(path)

  // Assert
  expect(outcome).toBe('EFBIG')
  expect(await readFile(path, 'utf8')).toBe('The old text')
  expect(await readdir(folder)).toEqual(['plan.md'])
})

test('a new file that does not fit is not left behind, also behind a link', async () => {
  // Arrange
  const { folder } = await makeFile()
  await symlink('gone.md', join(folder, 'shortcut.md'))

  // Act
  const outcomes = ['new.md', 'shortcut.md'].map((name) =>
    fillUp(join(folder, name)),
  )

  // Assert
  expect(outcomes).toEqual(['EFBIG', 'EFBIG'])
  expect(await readdir(folder)).toEqual(['plan.md', 'shortcut.md'])
})

test('a new file that does not fit leaves the file that another app put there meanwhile', async () => {
  // Arrange — the other app moves its file to the same place as soon as ours exists.
  const { folder, path } = await makeFile()
  const place = join(folder, 'new.md')

  // Act
  const outcome = fillUp(
    place,
    `const files = (await import('node:fs/promises')).default
     const { open } = files
     files.open = async (...args) => {
       const file = await open(...args)
       if (args[1] === 'wx')
         await files.rename(${JSON.stringify(path)}, ${JSON.stringify(place)})
       return file
     }
     ;(await import('node:module')).syncBuiltinESMExports()`,
  )

  // Assert
  expect(outcome).toBe('EFBIG')
  expect(await readFile(place, 'utf8')).toBe('The old text')
})

test.each([
  { length: 'shorter', text: 'New' },
  { length: 'longer', text: 'The new text, which is longer' },
  { length: 'empty', text: '' },
])('a $length text replaces the old one completely', async ({ text }) => {
  // Arrange
  const { path } = await makeFile()

  // Act
  const isReplaced = await replaceFile(
    path,
    Buffer.from(text),
    async () => true,
  )

  // Assert
  expect(isReplaced).toBe(true)
  expect(await readFile(path, 'utf8')).toBe(text)
})

test('links to a file that is gone stay links and get their file back', async () => {
  // Arrange — two links in a row, the second one in another folder.
  const { folder } = await makeFile()
  await mkdir(join(folder, 'other'))
  await symlink('other/second.md', join(folder, 'first.md'))
  await symlink('../gone.md', join(folder, 'other', 'second.md'))

  // Act
  await replaceFile(
    join(folder, 'first.md'),
    Buffer.from('The new text'),
    async () => true,
  )

  // Assert
  expect(await readFile(join(folder, 'gone.md'), 'utf8')).toBe('The new text')
  expect((await lstat(join(folder, 'first.md'))).isSymbolicLink()).toBe(true)
})

test('a file that changed right before the save is not replaced', async () => {
  // Arrange
  const { folder, path } = await makeFile()

  // Act
  const isReplaced = await replaceFile(
    path,
    Buffer.from('The new text'),
    async () => false,
  )

  // Assert
  expect(isReplaced).toBe(false)
  expect(await readFile(path, 'utf8')).toBe('The old text')
  expect(await readdir(folder)).toEqual(['plan.md'])
})

test('permissions, the creation date and a symbolic link survive a save', async () => {
  // Arrange
  const { folder, path } = await makeFile()
  await chmod(path, 0o640)
  const shortcut = join(folder, 'shortcut.md')
  await symlink(path, shortcut)
  const { birthtimeMs, ino } = await stat(path)

  // Act
  await replaceFile(shortcut, Buffer.from('The new text'), async () => true)

  // Assert
  expect(await readFile(path, 'utf8')).toBe('The new text')
  expect(await stat(path)).toMatchObject({ birthtimeMs, ino, mode: 0o100640 })
  expect((await lstat(shortcut)).isSymbolicLink()).toBe(true)
})

test.runIf(process.platform === 'darwin')(
  'a Finder tag survives a save',
  async () => {
    // Arrange
    const { path } = await makeFile()
    const tag = 'com.apple.metadata:_kMDItemUserTags'
    execFileSync('/usr/bin/xattr', ['-w', tag, 'Red', path])

    // Act
    await replaceFile(path, Buffer.from('The new text'), async () => true)

    // Assert
    expect(
      execFileSync('/usr/bin/xattr', ['-p', tag, path], { encoding: 'utf8' }),
    ).toBe('Red\n')
  },
)

test('both names of a file with two names hold the new text', async () => {
  // Arrange
  const { folder, path } = await makeFile()
  const other = join(folder, 'other.md')
  await link(path, other)

  // Act
  await replaceFile(path, Buffer.from('The new text'), async () => true)

  // Assert
  expect(await readFile(other, 'utf8')).toBe('The new text')
})

test('a file in a folder that takes no new files can still be saved', async () => {
  // Arrange
  const { folder, path } = await makeFile()
  await chmod(folder, 0o555)

  // Act
  await replaceFile(path, Buffer.from('The new text'), async () => true)

  // Assert
  expect(await readFile(path, 'utf8')).toBe('The new text')
})

test('a file that nobody may write is refused and keeps its text', async () => {
  // Arrange
  const { folder } = await makeFile()
  const path = join(folder, 'locked.md')
  await mkdir(join(folder, 'other'))
  await writeFile(path, 'The old text', { mode: 0o444 })

  // Act
  const save = replaceFile(path, Buffer.from('The new text'), async () => true)

  // Assert
  await expect(save).rejects.toMatchObject({ code: 'EACCES' })
  expect(await readFile(path, 'utf8')).toBe('The old text')
})

test('a file that another app swaps for an equal one is not written before a new comparison', async () => {
  // Arrange — the app keeps the first file as a backup, as many editors do.
  const { folder, path } = await makeFile()
  const backup = join(folder, 'backup.md')

  // Act
  const isReplaced = await replaceFile(
    path,
    Buffer.from('The new text'),
    async () => {
      await rename(path, backup)
      await writeFile(path, 'The old text')
      return true
    },
  )

  // Assert — nothing was written, so the caller compares again.
  expect(isReplaced).toBe(false)
  expect(await readFile(backup, 'utf8')).toBe('The old text')
  expect(await readFile(path, 'utf8')).toBe('The old text')
})

test('a link that goes up from a linked folder gets its file back where macOS looks for it', async () => {
  // Arrange — "jump" is a folder elsewhere, so "jump/.." is not the folder of the link.
  const { folder } = await makeFile()
  await mkdir(join(folder, 'other', 'child'), { recursive: true })
  await symlink(join(folder, 'other', 'child'), join(folder, 'jump'))
  await symlink('jump/../gone.md', join(folder, 'shortcut.md'))
  await writeFile(join(folder, 'gone.md'), 'Another file')

  // Act
  await replaceFile(
    join(folder, 'shortcut.md'),
    Buffer.from('The new text'),
    async () => true,
  )

  // Assert
  expect(await readFile(join(folder, 'other', 'gone.md'), 'utf8')).toBe(
    'The new text',
  )
  expect(await readFile(join(folder, 'gone.md'), 'utf8')).toBe('Another file')
})

test.each([
  { kind: 'an existing file', name: 'plan.md' },
  { kind: 'a new file', name: 'new.md' },
])(
  'another app that puts its file over $kind during the save is noticed',
  async ({ name }) => {
    // Arrange — the other app is faster than the end of the write.
    const { folder } = await makeFile()
    const place = join(folder, name)
    const theirs = join(folder, 'theirs.md')
    await writeFile(theirs, 'Their text')

    // Act
    const outcome = inOwnProcess(
      place,
      `const files = (await import('node:fs/promises')).default
       const { open } = files
       files.open = async (...args) => {
         const file = await open(...args)
         const sync = file.sync.bind(file)
         file.sync = async () => {
           await sync()
           await files.rename(${JSON.stringify(theirs)}, ${JSON.stringify(place)})
         }
         return file
       }
       ;(await import('node:module')).syncBuiltinESMExports()`,
    )

    // Assert
    expect(outcome).toBe('not written')
    expect(await readFile(place, 'utf8')).toBe('Their text')
  },
)

test('a link that another app turns to another file during the save is noticed', async () => {
  // Arrange — the link's own file is gone, so the save makes it again.
  const { folder, path } = await makeFile()
  const shortcut = join(folder, 'shortcut.md')
  await symlink('gone.md', shortcut)

  // Act
  const outcome = inOwnProcess(
    shortcut,
    `const files = (await import('node:fs/promises')).default
     const { open } = files
     files.open = async (...args) => {
       const file = await open(...args)
       const sync = file.sync.bind(file)
       file.sync = async () => {
         await sync()
         await files.rm(${JSON.stringify(shortcut)})
         await files.symlink(${JSON.stringify(path)}, ${JSON.stringify(shortcut)})
       }
       return file
     }
     ;(await import('node:module')).syncBuiltinESMExports()`,
  )

  // Assert
  expect(outcome).toBe('not written')
  expect(await readFile(shortcut, 'utf8')).toBe('The old text')
})
