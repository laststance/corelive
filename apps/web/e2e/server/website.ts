import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createWriteStream, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { refuseOtherDatabases } from './database'

const WEB = join(import.meta.dirname, '../..')
const START_LIMIT_MS = 30_000

/** What every visitor can read as Clerk's publishable key. With one for development, Clerk would send each browser
 * to its own server first. CoreLive for Mac allows scripts from this host. */
const CLERK = `pk_live_${btoa('clerk.corelive.app$')}`

/** Settings of the website. None of them is a secret, and none opens anything outside of the tests. */
const SETTINGS = {
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: CLERK,
  NEXT_PUBLIC_CLERK_SIGN_IN_URL: '/login',
  NEXT_PUBLIC_CLERK_SIGN_UP_URL: '/sign-up',
  NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL: '/home',
  CLERK_SECRET_KEY: 'e2e',
  WEBHOOK_SECRET: 'e2e',
  NEXT_TELEMETRY_DISABLED: '1',
  // Vitest says "test" here, and Next.js would build something else.
  NODE_ENV: 'production' as const,
  // As on Vercel, so that a day of a person is never by chance the day of the server.
  TZ: 'UTC',
}

/** Sends the website to the internet of the tests, when Node.js gets it before Next.js. */
const REROUTE = `--import=${pathToFileURL(join(import.meta.dirname, 'reroute.ts')).href}`

/** Empties what Next.js keeps of the answers of other hosts. A build of `pnpm build` would otherwise name the release
 * of the tests, and a build of the tests the real one. */
function forgetReleases(): void {
  rmSync(join(WEB, '.next/cache/fetch-cache'), { recursive: true, force: true })
}

/**
 * Builds the website as for people, with the settings of the tests. {@link setup} calls it once for a run.
 * @param internet - Address from {@link startInternet}. The start page gets the newest release from there.
 * @throws When the build fails. Its output stands above.
 * @example await buildWebsite(internet.address)
 */
export async function buildWebsite(internet: string): Promise<void> {
  forgetReleases()
  const build = spawn('pnpm', ['build'], {
    cwd: WEB,
    env: {
      ...process.env,
      ...SETTINGS,
      // A build asks the database nothing.
      DATABASE_URL: 'postgresql://localhost/none',
      E2E_INTERNET: internet,
      NODE_OPTIONS: REROUTE,
    },
    stdio: 'inherit',
  })
  // Nobody could sign in to this build, so `pnpm start` has to ask for a new one, also after Ctrl+C.
  process.once('exit', () => {
    build.kill()
    rmSync(join(WEB, '.next/BUILD_ID'), { force: true })
    forgetReleases()
  })
  const [code] = (await once(build, 'exit')) as [number | null]
  if (code !== 0) throw new Error('The website could not be built.')
}

/** The running website. */
interface Website {
  address: string
  stop: () => void
}

/**
 * Starts the built website on a free port.
 * @param database - Address from {@link createDatabase}.
 * @param internet - Address from {@link startInternet}. Every request to another host goes there.
 * @returns The website, as soon as it answers. Its output goes to `failures/website.log`.
 * @throws When the database is not one of these tests, or when the website does not start.
 * @example const website = await startWebsite(database.address, internet.address)
 */
export async function startWebsite(
  database: string,
  internet: string,
): Promise<Website> {
  refuseOtherDatabases(database)
  const server = spawn(
    process.execPath,
    [
      REROUTE,
      join(WEB, '../../node_modules/next/dist/bin/next'),
      ...['start', '--port', '0', '--hostname', 'localhost'],
    ],
    {
      cwd: WEB,
      // Nothing from the shell of a developer
      env: { ...SETTINGS, DATABASE_URL: database, E2E_INTERNET: internet },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  // It has nothing to save, and an open request must not hold it back.
  const stop = (): void => void server.kill('SIGKILL')
  process.once('exit', stop)
  const log = createWriteStream(join(WEB, 'e2e/failures/website.log'))
  server.stderr.pipe(log, { end: false })
  server.stdout.pipe(log, { end: false })

  const address = await new Promise<string | undefined>((resolve) => {
    let output = ''
    server.stdout.on('data', (text: Buffer) => {
      output += text.toString()
      // Next.js prints the port that it got, and the text can arrive in pieces.
      const found = /(http:\/\/localhost:\d+)\s/.exec(output)?.[1]
      if (found) resolve(found)
    })
    const giveUp = (): void => resolve(undefined)
    server.once('exit', giveUp).once('error', giveUp)
    setTimeout(giveUp, START_LIMIT_MS).unref()
  })
  if (address) return { address, stop }
  stop()
  throw new Error('The website did not start. See e2e/failures/website.log.')
}
