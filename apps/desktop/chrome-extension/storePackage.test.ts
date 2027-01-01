import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import { expect, test } from 'vitest'

const desktop = join(__dirname, '..')

/** Builds the ZIP for the Chrome Web Store, and gives its path. It needs the icons of `pnpm build:assets`. */
function buildForStore(): string {
  const printed = execFileSync(
    process.execPath,
    ['scripts/build-chrome-extension.mjs', '--store'],
    { cwd: desktop, encoding: 'utf8' },
  )
  return printed.trim().split('\n').at(-1)!
}

// Value: protects=the upload to the store; fails_when=the ZIP has the key of the folder in the app, which the store refuses, a file that the extension does not use, or misses one; no_claim=the decision of the store.
test('the store gets the extension without the key of the app, and only the files that it uses', () => {
  // Act
  const zip = buildForStore()

  // Assert
  expect(zip).toMatch(/\/corelive-chrome-\d+\.\d+\.\d+\.zip$/)
  const files = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' })
  expect(files.trim().split('\n').sort()).toEqual([
    'icons/icon-128x128.png',
    'icons/icon-16x16.png',
    'icons/icon-32x32.png',
    'icons/icon-48x48.png',
    'manifest.json',
    'popup.css',
    'popup.html',
    'popup.js',
  ])
  const manifest = JSON.parse(
    execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' }),
  ) as Record<string, unknown>
  expect(manifest).not.toHaveProperty('key')
  expect(manifest).toMatchObject({
    name: 'CoreLive',
    permissions: ['activeTab', 'nativeMessaging', 'storage'],
    homepage_url: 'https://www.corelive.app/help/chrome',
  })
}, 60_000)
