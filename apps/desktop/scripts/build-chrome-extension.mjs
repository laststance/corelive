/**
 * Builds the CoreLive extension for Chrome.
 *
 * - For the app: `electron:build:ts` runs it, and electron-builder copies the folder
 *   `dist-electron/chrome-extension` into the app, where the user loads it from Chrome with
 *   "Load unpacked".
 * - For the Chrome Web Store: `pnpm build:extension` and the workflow `release-chrome-extension.yml`
 *   run it with `--store`. It writes the ZIP `dist/chrome-store/corelive-chrome-<version>.zip`.
 *
 * @example node scripts/build-chrome-extension.mjs --store
 */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'
import { build } from 'vite'

/** Each icon with the empty pixels at its edge: the store wants 16 around the one of 128. */
const ICONS = [
  { size: 16, edge: 0 },
  { size: 32, edge: 0 },
  { size: 48, edge: 0 },
  { size: 128, edge: 16 },
]

const isForStore = process.argv.includes('--store')
const desktop = fileURLToPath(new URL('../', import.meta.url))
const source = join(desktop, 'chrome-extension')
const store = join(desktop, 'dist/chrome-store')
const output = isForStore
  ? join(store, 'extension')
  : join(desktop, 'dist-electron/chrome-extension')

// For the store also the ZIP of an older version goes away.
rmSync(isForStore ? store : output, { recursive: true, force: true })
mkdirSync(join(output, 'icons'), { recursive: true })
for (const file of ['popup.html', 'popup.css'])
  copyFileSync(join(source, file), join(output, file))

const manifest = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'))
if (!isForStore) {
  // Chrome makes the id of a folder from this public key, so the id is the same on every Mac. The
  // store has a key of its own for its item.
  const publicKey = readFileSync(join(source, 'extension-key.pub'), 'utf8')
  manifest.key = publicKey.replace(/-----[A-Z ]+-----|\s/g, '')
}
writeFileSync(
  join(output, 'manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
)

// The icon of the app has the empty edge of macOS, which makes it too small in a toolbar.
const artwork = await sharp(join(desktop, 'build/icons/icon-1024x1024.png'))
  .trim({ threshold: 128 })
  .toBuffer()
for (const { size, edge } of ICONS)
  await sharp(artwork)
    .resize(size - 2 * edge, size - 2 * edge)
    .extend({
      top: edge,
      bottom: edge,
      left: edge,
      right: edge,
      background: 'transparent',
    })
    .png()
    .toFile(join(output, 'icons', `icon-${size}x${size}.png`))

await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  root: desktop,
  build: {
    outDir: output,
    emptyOutDir: false,
    target: 'chrome126',
    // The files stay readable for whoever opens the folder that Settings shows, and for the
    // reviewers of the store.
    minify: false,
    modulePreload: false,
    rolldownOptions: {
      input: join(source, 'main.ts'),
      output: { entryFileNames: 'popup.js' },
    },
  },
})

if (isForStore) {
  const zip = join(store, `corelive-chrome-${manifest.version}.zip`)
  // Without what belongs to this Mac, such as the owner of the files, and without empty entries.
  execFileSync('zip', ['-X', '-D', '-q', '-r', zip, '.'], { cwd: output })
  process.stdout.write(`${zip}\n`)
}
