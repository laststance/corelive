import {
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
} from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

/** A release that GitHub never had, so that no answer of the real one passes a test. */
const NEWEST_RELEASE = '99.1.0'

const KEY_ID = 'e2e'
const SESSION_SECONDS = 3600

/** Writes the release file in the form of electron-builder. */
const updateFile = `version: ${NEWEST_RELEASE}
files:
  - url: CoreLive-${NEWEST_RELEASE}-arm64-mac.zip
    sha512: e2e
    size: 1000
  - url: CoreLive-${NEWEST_RELEASE}-arm64.dmg
    sha512: e2e
    size: 1000
releaseDate: '2027-01-01T00:00:00.000Z'
`

/**
 * Signs a session as Clerk does, for a person who is signed in without a sign-in.
 * @param key - The private key of {@link startInternet}, as PEM.
 * @returns The token that Clerk keeps in the cookie `__session`.
 * @example signSession(key, { id: 'user_1', email: 'ada@example.com' })
 */
export function signSession(
  key: string,
  person: { id: string; email: string },
): string {
  const now = Math.floor(Date.now() / 1000)
  const encode = (part: object): string =>
    Buffer.from(JSON.stringify(part)).toString('base64url')
  // Clerk marks the tokens of a session with this category, and refuses a cookie without it.
  const header = {
    alg: 'RS256',
    typ: 'JWT',
    kid: KEY_ID,
    cat: 'cl_B7d4PD111AAA',
  }
  const claims = {
    sub: person.id,
    sid: `sess_${randomUUID()}`,
    email: person.email,
    iss: 'https://clerk.corelive.app',
    azp: 'http://localhost',
    iat: now - 5,
    nbf: now - 5,
    exp: now + SESSION_SECONDS,
  }
  const content = `${encode(header)}.${encode(claims)}`
  return `${content}.${sign('sha256', Buffer.from(content), key).toString('base64url')}`
}

/** What the website and a browser find outside of this computer. */
interface Internet {
  address: string
  /** Signs the sessions, see {@link signSession}. */
  key: string
  close: () => void
}

/**
 * Plays every other host for the website and the browsers, so that no test reaches the real one. This is the one
 * place that replaces the sign-in: it plays Clerk.
 *
 * `/api.clerk.com/v1/jwks` stands for `https://api.clerk.com/v1/jwks`. A host or an address that is not here
 * answers 404. {@link setup} starts it once for a run.
 * @example const internet = await startInternet()
 */
export async function startInternet(): Promise<Internet> {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const key = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const publicKey = createPublicKey(key).export({ format: 'jwk' })
  const browserScript = readFileSync(
    join(import.meta.dirname, 'clerk.browser.js'),
  )
  const deletedUsers = new Set<string>()

  const server: Server = createServer((request, response) => {
    const answer = (
      status: number,
      type: string,
      body: string | Buffer,
    ): void =>
      void response
        .writeHead(status, {
          'content-type': type,
          'access-control-allow-origin': '*',
        })
        .end(body)
    const { pathname } = new URL(request.url ?? '/', 'http://localhost')
    const userId = /^\/api\.clerk\.com\/v1\/users\/(\w+)$/.exec(pathname)?.[1]

    if (pathname === '/api.clerk.com/v1/jwks')
      answer(
        200,
        'application/json',
        JSON.stringify({
          keys: [{ ...publicKey, kid: KEY_ID, alg: 'RS256', use: 'sig' }],
        }),
      )
    else if (userId && request.method === 'DELETE') {
      deletedUsers.add(userId)
      answer(
        200,
        'application/json',
        JSON.stringify({ id: userId, deleted: true }),
      )
    } else if (userId)
      answer(
        deletedUsers.has(userId) ? 404 : 200,
        'application/json',
        JSON.stringify({ id: userId }),
      )
    // Both scripts of Clerk, whatever their version
    else if (/^\/clerk\.corelive\.app\/npm\/@clerk\//.test(pathname))
      answer(200, 'text/javascript', browserScript)
    else if (pathname.endsWith('/releases/latest/download/latest-mac.yml'))
      answer(200, 'text/plain', updateFile)
    else answer(404, 'text/plain', `The E2E tests do not play ${pathname}.`)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return {
    address: `http://127.0.0.1:${port}`,
    key,
    close: () => void server.close(),
  }
}
