import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import type { TestProject } from 'vitest/node'

import { makeHiddenCopy, removeHiddenCopy } from './hiddenCopy'

const root = resolve(import.meta.dirname, '../../..')
const app = join(root, 'apps/desktop/dist/mac-arm64/CoreLive.app')

/** Tells whether the built app has every change of the code, so that no test passes on an old one.
 * @example if (!isBuilt()) build()
 */
function isBuilt(): boolean {
  const asar = join(app, 'Contents/Resources/app.asar')
  if (!existsSync(asar)) return false
  const builtAt = statSync(asar).mtimeMs
  // Everything that Git knows or would add, without what stays outside the app.
  const sources = execFileSync(
    'git',
    [
      ...['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      ...['--', 'apps/desktop', 'assets', 'packages', 'patches'],
      ...['scripts/build-assets.mjs', 'scripts/electron-builder.mjs'],
      ...['package.json', 'pnpm-lock.yaml'],
      ...[':!apps/desktop/e2e', ':!*.test.ts', ':!*.test.tsx', ':!*.md'],
      ':!apps/desktop/vitest.config.*',
    ],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean)
  // A folder knows when a file in it went away. Tools leave their own files in the folder of the app.
  const folders = new Set(sources.map((path) => dirname(path)))
  for (const folder of ['.', 'apps/desktop']) folders.delete(folder)
  return [...sources, ...folders].every((path) => {
    const entry = statSync(join(root, path), { throwIfNoEntry: false })
    return entry !== undefined && entry.mtimeMs < builtAt
  })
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
    // Vitest says "test" here, and the app would not be the one that people get.
    const { NODE_ENV: _, ...env } = process.env
    execFileSync('pnpm', ['electron:build:unsigned'], {
      cwd: join(root, 'apps/desktop'),
      env,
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
  return (): void => removeHiddenCopy(folder)
}

declare module 'vitest' {
  export interface ProvidedContext {
    /** The program of the hidden copy. */
    program: string
  }
}
