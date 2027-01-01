/**
 * Starts the real windows of CoreLive in a headless browser, for the pictures of the start page and
 * of the Chrome Web Store.
 *
 * `site-pictures.mjs` and `store-pictures.mjs` use it. The windows have made-up lines and an own
 * workspace, and need no account. They are the built ones: `pnpm build:assets && pnpm
 * electron:build:ts`.
 *
 * @module realWindows
 */
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export const desktop = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
)

/** The page that is open in Chrome. The made-up year has it too, today at 11:20. */
export const READ_PAGE = {
  title: 'How houseplants drink',
  url: 'https://example.com/how-houseplants-drink',
}

/** The place on earth where it is the afternoon now, so that the lines of today have times of a day. */
export const afternoon = (() => {
  const hours = 16 - new Date().getUTCHours()
  // No zone is more than 14 hours ahead, and the afternoon of yesterday serves as well.
  const offset = hours > 14 ? hours - 24 : hours
  // The names of these zones count the other way round.
  return offset === 0
    ? 'Etc/GMT'
    : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
})()

/** Starts the LiveEditor of a new device, or of one with a year of lines, and returns its address. */
export async function startLiveEditor(fixture = 'local-only') {
  const child = spawn(
    'pnpm',
    ['exec', 'tsx', 'scripts/qa-offline-editor.ts', '--fixture', fixture],
    {
      cwd: desktop,
      env: { ...process.env, TZ: afternoon },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  // One JSON line says where it listens; other lines may stand around it.
  for await (const line of createInterface({ input: child.stdout })) {
    if (!line.startsWith('{')) continue
    const { url, pid } = JSON.parse(line)
    return { url, stop: () => process.kill(pid, 'SIGTERM') }
  }
  throw new Error('The LiveEditor fixture did not start')
}

/** Serves the built popup, because a page from a file cannot load its module. */
export async function startPopup() {
  const folder = path.join(desktop, 'dist-electron/chrome-extension')
  const types = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
  }
  const server = createServer(async (request, response) => {
    const file = path.join(folder, path.basename(request.url ?? 'popup.html'))
    try {
      const body = await readFile(file)
      response.setHeader(
        'Content-Type',
        types[path.extname(file)] ?? 'image/png',
      )
      response.end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}/popup.html`,
    stop: () => server.close(),
  }
}
