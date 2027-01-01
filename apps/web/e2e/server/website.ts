import { execFileSync, spawn } from 'node:child_process'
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
  // Vitest says "test" here, and Next.js would build something else.
  NODE_ENV: 'production' as const,
  // As on Vercel, so that a day of a person is never by chance the day of the server.
  TZ: 'UTC',
}

/**
 * Builds the website as for people, with the settings of the tests. {@link setup} calls it once for a run.
 * @example buildWebsite()
 */
export function buildWebsite(): void {
  execFileSync('pnpm', ['build'], {
    cwd: WEB,
    env: {
      ...process.env,
      ...SETTINGS,
      // A build asks the database nothing.
      DATABASE_URL: 'postgresql://localhost/none',
    },
    stdio: 'inherit',
  })
}

/** Makes `pnpm start` ask for a new build, because nobody could sign in to this one.
 * @example forgetBuild()
 */
export function forgetBuild(): void {
  rmSync(join(WEB, '.next/BUILD_ID'), { force: true })
}

/** The running website. */
interface Website {
  address: string
  stop: () => Promise<void>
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
  const reroute = pathToFileURL(join(import.meta.dirname, 'reroute.ts')).href
  const server = spawn(
    process.execPath,
    [
      `--import=${reroute}`,
      join(WEB, '../../node_modules/next/dist/bin/next'),
      ...['start', '--port', '0', '--hostname', 'localhost'],
    ],
    {
      cwd: WEB,
      env: {
        ...process.env,
        ...SETTINGS,
        DATABASE_URL: database,
        E2E_INTERNET: internet,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  const log = createWriteStream(join(WEB, 'e2e/failures/website.log'))
  server.stderr.pipe(log, { end: false })
  server.stdout.pipe(log, { end: false })
  const stop = async (): Promise<void> => {
    if (server.exitCode !== null || server.signalCode !== null) return
    server.kill()
    await once(server, 'exit')
  }

  const address = await new Promise<string | undefined>((resolve) => {
    let output = ''
    server.stdout.on('data', (text: Buffer) => {
      output += text.toString()
      // Next.js prints the port that it got.
      const found = /http:\/\/localhost:\d+/.exec(output)?.[0]
      if (found) resolve(found)
    })
    server.once('exit', () => resolve(undefined))
    setTimeout(() => resolve(undefined), START_LIMIT_MS).unref()
  })
  if (address) return { address, stop }
  await stop()
  throw new Error('The website did not start. See e2e/failures/website.log.')
}
