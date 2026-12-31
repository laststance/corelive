/**
 * @fileoverview Replacing a user's file, on real files.
 *
 * Value: protects=the text a file held before a save that fails; fails_when=half of the new text or nothing is
 * left, or the file loses its permissions, its Finder tag or its link; no_claim=a real full disk, which was
 * tried by hand: the old way left 0 bytes.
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

/** Stands for a disk that fills up: half of the text arrives, then the write fails. */
const halfThenFail = (): Buffer =>
  (async function* () {
    yield 'The new'
    throw new Error('ENOSPC: no space left on device')
  })() as unknown as Buffer

test.each([
  { kind: 'a plain file', hasOtherName: false },
  { kind: 'a file with a second name', hasOtherName: true },
])(
  'a save that fails halfway leaves $kind as it was, and nothing beside it',
  async ({ hasOtherName }) => {
    // Arrange
    const { folder, path } = await makeFile()
    if (hasOtherName) await link(path, join(folder, 'other.md'))
    const before = await readdir(folder)

    // Act
    const save = replaceFile(path, halfThenFail(), async () => true)

    // Assert
    await expect(save).rejects.toThrow('no space left')
    expect(await readFile(path, 'utf8')).toBe('The old text')
    expect(await readdir(folder)).toEqual(before)
  },
)

test('a new file that fails halfway is not left behind', async () => {
  // Arrange
  const { folder } = await makeFile()

  // Act
  const save = replaceFile(
    join(folder, 'new.md'),
    halfThenFail(),
    async () => true,
  )

  // Assert
  await expect(save).rejects.toThrow('no space left')
  expect(await readdir(folder)).toEqual(['plan.md'])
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

test('permissions and a symbolic link survive a save', async () => {
  // Arrange
  const { folder, path } = await makeFile()
  await chmod(path, 0o640)
  const shortcut = join(folder, 'shortcut.md')
  await symlink(path, shortcut)

  // Act
  await replaceFile(shortcut, Buffer.from('The new text'), async () => true)

  // Assert
  expect(await readFile(path, 'utf8')).toBe('The new text')
  expect((await stat(path)).mode & 0o777).toBe(0o640)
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
