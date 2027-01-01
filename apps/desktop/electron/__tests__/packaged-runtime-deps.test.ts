import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, test } from 'vitest'

/**
 * Regression guard for the v0.8.0/v0.8.1 packaging bug: electron-builder + pnpm
 * (nodeLinker: hoisted) silently drops LEAF transitive packages from the
 * production app.asar even though they are installed locally. The fix is to
 * promote each needed leaf to a DIRECT dependency in package.json, which forces
 * electron-builder's dependency walk to bundle it.
 *
 * This is a TEST, not just a comment, because `ms`/`wrappy` are never imported
 * directly in our source — a routine `depcheck`/`knip`/manual cleanup would flag
 * them as "unused" and remove them, silently reintroducing the bug. Removing
 * either must fail loudly in CI (test.yml runs `pnpm test:electron`) instead of
 * shipping a broken desktop build that only fails at runtime on a user's Mac.
 */

// Arrange (shared): read the real package.json from the repo root. vitest runs
// with cwd = project root, so this resolves the same file electron-builder reads.
const packageJson = JSON.parse(
  readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'),
) as { dependencies?: Record<string, string> }
const dependencies = packageJson.dependencies ?? {}

describe('packaged Electron bundles the leaf deps electron-builder+pnpm would drop', () => {
  // `ms` is REQUIRED at runtime: debug/src/common.js calls require('ms'), and
  // the chain is debug <- builder-util-runtime <- electron-updater. With `ms`
  // absent from the asar, electron-updater throws MODULE_NOT_FOUND at load time,
  // so the WHOLE auto-update mechanism dies — silently, because the failure is
  // caught and the app keeps running but can never update itself again.
  test('keeps "ms" as a direct dependency so packaged electron-updater can load and auto-update stays alive', () => {
    // Act
    const declaredMsRange = dependencies.ms

    // Assert: present as a non-empty semver range (version is free to bump; the
    // invariant is only that ms remains a declared direct dependency).
    expect(typeof declaredMsRange).toBe('string')
    expect(declaredMsRange).toBeTruthy()
  })

  // `wrappy` is DEFENSIVE only — it is NOT in electron-updater's require closure.
  // It was reachable solely via the pino-pretty crash path (pino-pretty -> pump
  // -> once -> wrappy), which the logger gate (computeShouldUsePrettyTransport)
  // already neutralizes in packaged builds. It is pinned as belt-and-suspenders
  // so that path can never crash on a missing leaf if the gate ever regresses.
  test('keeps "wrappy" as a direct dependency to harden the pino-pretty crash path against the leaf drop', () => {
    // Act
    const declaredWrappyRange = dependencies.wrappy

    // Assert
    expect(typeof declaredWrappyRange).toBe('string')
    expect(declaredWrappyRange).toBeTruthy()
  })

  // `node-gyp-build` is REQUIRED at runtime by uiohook-napi: its dist/index.js
  // calls require('node-gyp-build') to resolve the correct prebuilt .node for the
  // platform/arch. It is a hoisted LEAF (uiohook-napi's only dependency), so the
  // same electron-builder+pnpm drop would leave the unpacked uiohook-napi unable
  // to load — silently disabling #111 lone-modifier shortcuts in packaged builds.
  // Pinned direct so the asar always bundles it.
  test('keeps "node-gyp-build" as a direct dependency so packaged uiohook-napi can resolve its prebuilt binary', () => {
    // Act
    const declaredNodeGypBuildRange = dependencies['node-gyp-build']

    // Assert
    expect(typeof declaredNodeGypBuildRange).toBe('string')
    expect(declaredNodeGypBuildRange).toBeTruthy()
  })

  // `uiohook-napi` is the native key-tap powering #111 lone-modifier shortcuts.
  // It is imported only via a runtime require() in loadUiohook (the CJS main
  // process), never a static import our source-scanners can see, so a cleanup
  // pass could flag it as unused. Pinned direct so the desktop build keeps it.
  test('keeps "uiohook-napi" as a direct dependency so the native lone-modifier tap ships in the app', () => {
    // Act
    const declaredUiohookRange = dependencies['uiohook-napi']

    // Assert
    expect(typeof declaredUiohookRange).toBe('string')
    expect(declaredUiohookRange).toBeTruthy()
  })
})

// GitHub gives us 5 Macs at a time. As long as each pull request took one, they waited in a queue.
test('only a version tag, or somebody by hand, takes a Mac of GitHub', () => {
  // Arrange
  const read = (file: string): string =>
    readFileSync(
      new URL(`../../../../.github/workflows/${file}`, import.meta.url),
      'utf8',
    )
  const folder = new URL('../../../../.github/workflows/', import.meta.url)

  // Act
  const withMac = readdirSync(folder).filter((file) =>
    read(file).includes('runs-on: macos'),
  )
  const releaseTriggers = read('build-and-release.yml')
    .split(/^on:\n/m)[1]
    ?.split(/^\S/m)[0]
    ?.trimEnd()
  const macJob = read('e2e.yml').split('\n  mac-app:\n')[1]

  // Assert
  expect(withMac).toEqual(['build-and-release.yml', 'e2e.yml'])
  expect(releaseTriggers).toBe("  push:\n    tags:\n      - 'v*'")
  expect(read('e2e.yml').split('runs-on: macos')).toHaveLength(2)
  expect(macJob).toContain(
    "    if: github.ref_type == 'tag' || github.event_name == 'workflow_dispatch'\n    runs-on: macos-26\n",
  )
})

test('a Mac build is verified through the bundled MCP launcher before its artifacts are uploaded', () => {
  // Arrange
  const workflow = readFileSync(
    new URL(
      '../../../../.github/workflows/build-and-release.yml',
      import.meta.url,
    ),
    'utf8',
  )
  const buildJob =
    workflow.split(/^  build:\s*$/m)[1]?.split(/^  [\w-]+:\s*$/m)[0] ?? ''
  const steps = buildJob.split(/^      - name: /m)
  // Act
  const build = steps.findIndex((step) =>
    step.includes('pnpm electron:build:mac'),
  )
  const check = steps.findIndex((step) =>
    step.includes('run: pnpm --filter @corelive/desktop qa:mcp-package'),
  )
  const upload = steps.findIndex((step) =>
    step.startsWith('Upload build artifacts'),
  )
  // Assert
  expect(build).toBeGreaterThan(-1)
  expect(check).toBeGreaterThan(build)
  expect(upload).toBeGreaterThan(check)
  expect(steps[check]).not.toMatch(/^        (?:if|continue-on-error):/m)
})

test('tag publication waits for an Apple Silicon runner to open the signed archive from that same build', () => {
  // Arrange
  const workflow = readFileSync(
    new URL(
      '../../../../.github/workflows/build-and-release.yml',
      import.meta.url,
    ),
    'utf8',
  )
  const signedJob = workflow
    .split('  signed-mac-package:\n')[1]
    ?.split('\n  release:\n')[0]

  // Act
  const release = workflow.split('\n  release:\n')[1]

  // Assert
  expect(signedJob).toContain('needs: build')
  expect(signedJob).toContain('runs-on: macos-26\n')
  expect(signedJob).toContain('name: electron-app-macos')
  expect(signedJob).toContain('CoreLive-${GITHUB_REF_NAME#v}-arm64-mac.zip')
  expect(signedJob).toContain('qa:mcp-package "$app" --hosted-cold-start')
  expect(release).toContain('needs: [build, signed-mac-package, e2e]')
})
