import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The copy has a name of its own, so macOS never takes it for the CoreLive of the person at this Mac. */
const BUNDLE_ID = 'com.corelive.e2e'

/**
 * Makes a copy of a `CoreLive.app` that can run without being seen.
 *
 * The program and the bytes of `app.asar` are those of the original. Only the way in is another one:
 * `hidden.cjs` starts first, macOS gives the copy no Dock icon, and the copy does not claim
 * `corelive://`. {@link setup} makes one for a run of the tests.
 *
 * @param original - A built or published app. It stays as it is.
 * @param folder - An existing folder for the copy.
 * @returns The script that starts it. Its output also goes to `app.log` in the home folder.
 * @example makeHiddenCopy('dist/mac-arm64/CoreLive.app', folder) // => '<folder>/start.sh'
 */
export function makeHiddenCopy(original: string, folder: string): string {
  const copy = join(folder, 'CoreLive.app')
  execFileSync('/bin/cp', ['-Rc', original, copy])

  // Electron takes `app.asar` before the folder `app`, so the original has to stand elsewhere.
  const resources = join(copy, 'Contents/Resources')
  mkdirSync(join(resources, 'built'))
  for (const name of ['app.asar', 'app.asar.unpacked'])
    renameSync(join(resources, name), join(resources, 'built', name))
  mkdirSync(join(resources, 'app'))
  copyFileSync(
    join(import.meta.dirname, 'hidden.cjs'),
    join(resources, 'app/hidden.cjs'),
  )
  writeFileSync(join(resources, 'app/package.json'), '{"main":"hidden.cjs"}')

  const plist = join(copy, 'Contents/Info.plist')
  for (const change of [
    ['-replace', 'CFBundleIdentifier', '-string', BUNDLE_ID],
    ['-replace', 'LSBackgroundOnly', '-bool', 'YES'],
    ['-remove', 'CFBundleURLTypes'],
  ])
    execFileSync('/usr/bin/plutil', [...change, plist])
  // macOS starts no program whose bundle differs from its signature.
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', copy], {
    stdio: 'pipe',
  })
  // Playwright reads the first lines of the app before a test could, so the log is written here.
  const start = join(folder, 'start.sh')
  writeFileSync(
    start,
    `#!/bin/bash
exec "${copy}/Contents/MacOS/CoreLive" "$@" \\
  > >(tee -a "$HOME/app.log") 2> >(tee -a "$HOME/app.log" >&2)
`,
    { mode: 0o755 },
  )
  return start
}

/** Removes the folder with a hidden copy, and the settings that macOS keeps for it elsewhere.
 * @example removeHiddenCopy(folder)
 */
export function removeHiddenCopy(folder: string): void {
  rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
  // The service that owns the file would write it again, so it has to forget the settings first.
  spawnSync('/usr/bin/defaults', ['delete', BUNDLE_ID])
  rmSync(join(homedir(), `Library/Preferences/${BUNDLE_ID}.plist`), {
    force: true,
  })
}
