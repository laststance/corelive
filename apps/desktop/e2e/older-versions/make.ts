/**
 * Writes the data folder of a published version, for `olderVersions.test.ts`.
 *
 * It downloads the published CoreLive, uses it as a person does, without showing it, and keeps the
 * files that it leaves: the notes and `config.json`. Run it for a new version that changes what is
 * saved: `pnpm --filter @corelive/desktop e2e:older-version 0.36.0`.
 *
 * @module make
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CoreLive, waitFor } from '../CoreLive'
import { makeHiddenCopy, removeHiddenCopy } from '../hiddenCopy'

/** Writes two notes, finishes three lines and changes two settings, with made-up words.
 * @example await write(app)
 */
async function write(app: CoreLive): Promise<void> {
  /** Finishes the line with the caret, and waits for its mark. */
  const finish = async (line: string): Promise<void> => {
    await app.press('Meta+Enter')
    await waitFor(async () =>
      assert.equal(
        (await app.note.inputValue()).split('\n').at(-1),
        `- [x] ${line}`,
      ),
    )
  }
  await app.note.click()
  await app.type('Water the plants')
  await finish('Water the plants')
  await app.type('\n請求書を送る 📮')
  await finish('請求書を送る 📮')
  await app.type(
    '\nCall the dentist\n  in the morning\n\nafter an empty line  ',
  )

  await app.createCategory('Work')
  // 0.33.0 and older show the list of categories then, and stay in the note that was open.
  await app.press('Escape')
  await app.openCategory('Work')
  await app.note.click()
  await app.type('Reply to Ada')
  await finish('Reply to Ada')
  await app.type('\nHalf a sent')

  await app.chooseMenu('CoreLive', 'Settings...')
  for (const name of ['Clear finished lines', 'Keep on top'])
    await (await app.findSwitch(name)).click()
}

const version = process.argv[2]
if (!version) throw new Error('Name a published version, for example 0.36.0.')
const folder = mkdtempSync(join(tmpdir(), 'corelive-older-'))
const archive = `CoreLive-${version}-arm64-mac.zip`
try {
  execFileSync(
    'gh',
    [
      ...['release', 'download', `v${version}`, '--pattern', archive],
      ...['--repo', 'laststance/corelive', '--dir', folder],
    ],
    { stdio: 'inherit' },
  )
  const published = join(folder, 'published')
  execFileSync('/usr/bin/ditto', ['-x', '-k', join(folder, archive), published])
  const app = await CoreLive.open(
    makeHiddenCopy(join(published, 'CoreLive.app'), folder),
    folder,
  )
  try {
    await write(app)
  } finally {
    await app.end().finally(() => app.kill())
  }
  const kept = join(import.meta.dirname, version)
  rmSync(kept, { recursive: true, force: true })
  for (const name of ['offline', 'config.json'])
    cpSync(join(folder, 'data', name), join(kept, name), { recursive: true })
} finally {
  removeHiddenCopy(folder)
}
