import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { lazyLoadManager } from './LazyLoadManager'

let folder: string
let hooks: ReturnType<typeof registerHooks>

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'corelive-loader-'))
  // Only the build makes the files that the loader names, so Node finds those of the test.
  hooks = registerHooks({
    resolve: (specifier, context, next) =>
      /^\.\/\w+Manager\.cjs$/.test(specifier)
        ? {
            url: pathToFileURL(join(folder, specifier)).href,
            format: 'commonjs',
            shortCircuit: true,
          }
        : next(specifier, context),
  })
})

afterEach(() => {
  hooks.deregister()
  rmSync(folder, { recursive: true })
})

describe('deferred Electron managers', () => {
  // Value: protects=one tray, one menu and one set of shortcuts; fails_when=a second load makes a second copy of a manager; no_claim=that the built files have these names, which the E2E shows.
  test('a manager that is loaded twice is the same one', async () => {
    // Arrange
    writeFileSync(
      join(folder, 'MenuManager.cjs'),
      'exports.MenuManager = class {}',
    )

    // Act
    const first = await lazyLoadManager.loadComponent('MenuManager')
    const second = await lazyLoadManager.loadComponent('MenuManager')

    // Assert
    expect(first).toBeTypeOf('function')
    expect(second).toBe(first)
  })

  test('allows startup to retry a manager whose first module load failed', async () => {
    // Arrange
    const file = join(folder, 'SystemTrayManager.cjs')
    writeFileSync(file, 'throw new Error("Module unavailable")')

    // Act
    await expect(
      lazyLoadManager.loadComponent('SystemTrayManager'),
    ).rejects.toThrow('Module unavailable')
    writeFileSync(file, 'exports.SystemTrayManager = class {}')
    const recovered = await lazyLoadManager.loadComponent('SystemTrayManager')

    // Assert
    expect(recovered).toBeTypeOf('function')
  })
})
