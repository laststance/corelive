/**
 * Builds the CoreLive extension for Chrome into `dist-electron/chrome-extension`.
 *
 * `electron:build:ts` runs it, and electron-builder copies the folder into the app, where the
 * user loads it from Chrome with "Load unpacked".
 *
 * @example node scripts/build-chrome-extension.mjs
 */
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'vite'

const desktop = fileURLToPath(new URL('../', import.meta.url))
const source = join(desktop, 'chrome-extension')
const output = join(desktop, 'dist-electron/chrome-extension')

rmSync(output, { recursive: true, force: true })
mkdirSync(join(output, 'icons'), { recursive: true })
for (const file of ['popup.html', 'popup.css'])
  copyFileSync(join(source, file), join(output, file))
// Chrome makes the extension's id from this public key, so the id is the same on every Mac.
const publicKey = readFileSync(join(source, 'extension-key.pub'), 'utf8')
const manifest = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'))
manifest.key = publicKey.replace(/-----[A-Z ]+-----|\s/g, '')
writeFileSync(
  join(output, 'manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
)
for (const size of [16, 32, 48, 128]) {
  const icon = `icon-${size}x${size}.png`
  copyFileSync(join(desktop, 'build/icons', icon), join(output, 'icons', icon))
}
await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  root: desktop,
  build: {
    outDir: output,
    emptyOutDir: false,
    target: 'chrome126',
    // The files stay readable for whoever opens the folder that Settings shows.
    minify: false,
    modulePreload: false,
    rolldownOptions: {
      input: join(source, 'main.ts'),
      output: { entryFileNames: 'popup.js' },
    },
  },
})
