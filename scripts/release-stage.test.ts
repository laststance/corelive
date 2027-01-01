/**
 * The places outside of the two apps where a person reads the name or a version of CoreLive.
 *
 * `apps/web/src/app/releaseStage.test.tsx` and `apps/desktop/renderer/releaseStage.test.tsx` have the others.
 */
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, onTestFinished, test } from 'vitest'

import { withStage } from '../packages/desktop-contract/src/release-stage'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const STAGE_FILE = 'packages/desktop-contract/src/release-stage.ts'

/** Runs the step that publishes a release, with a stand-in for `gh` that writes down what it gets.
 * @returns What `gh release create` got, one part after the other.
 * @example publish('v0.37.0') // => ['release', 'create', 'v0.37.0', …]
 */
function publish(tag: string): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'corelive-release-'))
  onTestFinished(() => rmSync(folder, { recursive: true }))
  const workflow = readFileSync(
    join(ROOT, '.github/workflows/build-and-release.yml'),
    'utf8',
  )
  const step = workflow
    .split('- name: Create or update release\n')[1]
    .split('        run: |\n')[1]
    .split(/\n\n  \S/)[0]
    .replace(/^ {10}/gm, '')
  mkdirSync(join(folder, 'artifacts'))
  mkdirSync(join(folder, dirname(STAGE_FILE)), { recursive: true })
  cpSync(join(ROOT, STAGE_FILE), join(folder, STAGE_FILE))
  const app = `CoreLive-${tag.slice(1)}-arm64`
  for (const file of [
    `${app}.dmg`,
    `${app}-mac.zip`,
    `${app}-mac.zip.blockmap`,
    'latest-mac.yml',
    'checksums.json',
  ])
    writeFileSync(join(folder, 'artifacts', file), 'content')
  // No release has this tag yet, so `view` fails as it does for a new one.
  writeFileSync(
    join(folder, 'gh'),
    '#!/bin/bash\n[ "$2" = view ] && exit 1\nprintf "%s\\n" "$@" > sent.txt\n',
  )
  chmodSync(join(folder, 'gh'), 0o755)
  execFileSync(
    'bash',
    ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step],
    {
      cwd: folder,
      env: {
        PATH: `${folder}:${process.env.PATH}`,
        GITHUB_REF_NAME: tag,
        NODE_ENV: 'test',
      },
    },
  )
  return readFileSync(join(folder, 'sent.txt'), 'utf8').trim().split('\n')
}

// Value: protects=whoever reads the list of releases, and every installed app; fails_when=a title has no stage, or the tag, a file or the kind of release changes with it; no_claim=that GitHub takes it.
test('a release on GitHub has the stage in its title and nowhere else', () => {
  expect(publish('v0.37.0')).toEqual([
    'release',
    'create',
    'v0.37.0',
    'artifacts/CoreLive-0.37.0-arm64.dmg',
    'artifacts/CoreLive-0.37.0-arm64-mac.zip',
    'artifacts/CoreLive-0.37.0-arm64-mac.zip.blockmap',
    'artifacts/latest-mac.yml',
    'artifacts/checksums.json',
    '--generate-notes',
    '--title',
    'v0.37.0 Alpha',
  ])
})

test('the window of the DMG names the version with the stage, and its files do not', () => {
  // Arrange
  const config = JSON.parse(
    readFileSync(join(ROOT, 'apps/desktop/electron-builder.json'), 'utf8'),
  ) as {
    dmg: { title: string; artifactName: string }
    mac: { artifactName: string }
  }

  // Assert
  expect(config.dmg.title).toBe(withStage('${productName} ${version}'))
  expect(config.dmg.artifactName).toBe(
    '${productName}-${version}-${arch}.${ext}',
  )
  expect(config.mac.artifactName).toBe(
    '${productName}-${version}-${arch}-mac.${ext}',
  )
})

test('the README says in its first lines that CoreLive is an alpha, PRODUCT.md names the stage, and the help explains it', () => {
  const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8')
  expect(read('apps/web/src/app/(site)/help/_content/articles.ts')).toContain(
    withStage('What does').concat(' mean?'),
  )
  expect(read('README.md').split('\n').slice(0, 6).join('\n')).toContain(
    'CoreLive is in alpha: it changes often, and a new version can work differently.',
  )
  expect(read('PRODUCT.md')).toMatch(/^## Stage\n\nCoreLive is an alpha\./m)
})

// Value: protects=whoever finds CoreLive in the Chrome Web Store first; fails_when=its description does not say what the stage means, or the promo pictures show the name without it; no_claim=that the pictures in the store are the newest ones.
test('the listing in the Chrome Web Store says that CoreLive is an alpha', () => {
  const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8')
  expect(read('apps/desktop/chrome-extension/store/listing.md')).toContain(
    'CoreLive is in alpha: it changes often, and a new version can work differently.',
  )
  expect(read('apps/desktop/scripts/store-pictures.mjs')).toContain(
    'CoreLive <small>${RELEASE_STAGE}</small>',
  )
})
