import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { TestProject } from 'vitest/node'

import { BUNDLE_ID, makeHiddenCopy } from './hiddenCopy'

const desktop = resolve(import.meta.dirname, '..')
const app = join(desktop, 'dist/mac-arm64/CoreLive.app')
/** Everything that the built app is made of. */
const sources = [
  'electron',
  'renderer',
  'package.json',
  '../../packages/desktop-contract/src',
  '../../packages/live-editor/src',
]

/** Tells whether the built app has every change of the code, so that no test passes on an old one.
 * @example if (!isBuilt()) build()
 */
function isBuilt(): boolean {
  const asar = join(app, 'Contents/Resources/app.asar')
  if (!existsSync(asar)) return false
  const builtAt = statSync(asar).mtimeMs
  return sources
    .map((source) => join(desktop, source))
    .flatMap((path) =>
      statSync(path).isFile()
        ? [path]
        : readdirSync(path, { recursive: true, encoding: 'utf8' })
            .filter((name) => !/\.test\.tsx?$/.test(name))
            .map((name) => join(path, name)),
    )
    .every((path) => statSync(path).mtimeMs < builtAt)
}

/**
 * Prepares one run: the built app, and its hidden copy in a folder that goes away afterwards.
 * Vitest calls it once before all files.
 * @returns What ends the run.
 */
export default function setup(project: TestProject): () => void {
  if (!isBuilt()) {
    // A build here would test another app than the one that the workflow checks and publishes.
    if (process.env.CI)
      throw new Error(`${app} is missing or older than the code.`)
    execFileSync('pnpm', ['electron:build:unsigned'], {
      cwd: desktop,
      stdio: 'inherit',
    })
  }
  // Pictures of an earlier run would pass for those of this one.
  rmSync(join(import.meta.dirname, 'failures'), {
    recursive: true,
    force: true,
  })
  const folder = mkdtempSync(join(tmpdir(), 'corelive-e2e-'))
  project.provide('program', makeHiddenCopy(app, folder))
  return (): void => {
    rmSync(folder, { recursive: true, force: true })
    // macOS keeps a file with the settings of each app, outside every folder of the run.
    spawnSync('/usr/bin/defaults', ['delete', BUNDLE_ID])
    rmSync(join(homedir(), `Library/Preferences/${BUNDLE_ID}.plist`), {
      force: true,
    })
  }
}

declare module 'vitest' {
  export interface ProvidedContext {
    /** The program of the hidden copy. */
    program: string
  }
}
