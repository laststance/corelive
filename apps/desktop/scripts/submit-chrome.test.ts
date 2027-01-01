import { spawnSync } from 'node:child_process'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, onTestFinished, test, vi } from 'vitest'

import { submitChrome } from './submit-chrome.mjs'

// Made for this run. It signs nothing outside of these tests.
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})
const env = {
  CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL: 'account-of-the-test',
  CHROME_SERVICE_ACCOUNT_PRIVATE_KEY: privateKey,
  CHROME_PUBLISHER_ID: 'publisher-123',
  CHROME_EXTENSION_ID: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
}
const TOKEN = { access_token: 'new-token', token_type: 'Bearer' }
const ITEM = {
  name: 'publishers/publisher-123/items/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  itemId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
}

/** A store that gives these answers, one for each request. */
function fakeStore(...answers: (object | Response | Error)[]) {
  return vi.fn(
    async (_url: string, _options: RequestInit): Promise<Response> => {
      const answer = answers.shift()
      if (!answer) throw new Error('The test expected no further request')
      if (answer instanceof Error) throw answer
      return answer instanceof Response ? answer : Response.json(answer)
    },
  )
}

/** Writes a file that begins like a ZIP, or with other bytes. */
async function writeZip(bytes: string | Buffer = 'PK\u0003\u0004') {
  const folder = await mkdtemp(join(tmpdir(), 'corelive-store-'))
  onTestFinished(async () => rm(folder, { recursive: true }))
  const path = join(folder, 'corelive-chrome.zip')
  await writeFile(path, bytes)
  return path
}

/** The addresses that were asked, in their order. */
const asked = (request: ReturnType<typeof fakeStore>): string[] =>
  request.mock.calls.map(([url]) => url)

/** The JWT of the first request in its three parts. */
function sentAssertion(request: ReturnType<typeof fakeStore>): string[] {
  const body = request.mock.calls[0]![1].body as URLSearchParams
  return body.get('assertion')!.split('.')
}

// Value: protects=checking the secrets at any time; fails_when=a dry run uploads or submits, or needs an item that is not waiting; no_claim=the real answers of Google.
test('a dry run signs in and reads the state of the item, and changes nothing', async () => {
  // Arrange
  const request = fakeStore(TOKEN, {
    ...ITEM,
    submittedItemRevisionStatus: { state: 'PENDING_REVIEW' },
  })
  const log = vi.fn()

  // Act
  await submitChrome({ env, isDryRun: true, request, log })

  // Assert
  expect(asked(request)).toEqual([
    'https://oauth2.googleapis.com/token',
    'https://chromewebstore.googleapis.com/v2/publishers/publisher-123/items/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:fetchStatus',
  ])
  expect(request.mock.calls[1]![1].method).toBeUndefined()
  expect(log.mock.calls).toEqual([
    [
      'Signed in to the Chrome Web Store. Submitted: PENDING_REVIEW. Published: none.',
    ],
  ])
})

// Value: protects=knowing what the store has; fails_when=an item that is public, or was taken down, looks like one that was never submitted; no_claim=why the store took it down.
test('a dry run says what is public, and that the store took the item down', async () => {
  // Arrange
  const request = fakeStore(TOKEN, {
    ...ITEM,
    publishedItemRevisionStatus: {
      state: 'PUBLISHED',
      distributionChannels: [{ deployPercentage: 100, crxVersion: '1.1.0' }],
    },
    takenDown: true,
  })
  const log = vi.fn()

  // Act
  await submitChrome({ env, isDryRun: true, request, log })

  // Assert
  expect(log.mock.calls).toEqual([
    [
      'Signed in to the Chrome Web Store. Submitted: none. Published: PUBLISHED 1.1.0. The store took the item down: look at the dashboard.',
    ],
  ])
})

// Value: protects=finding out why a release failed; fails_when=the log has only a number; no_claim=other reasons of the store, which its dashboard gives.
test('a refused upload names the version, the usual reason', async () => {
  // Arrange
  const zipPath = await writeZip()
  const request = fakeStore(
    TOKEN,
    ITEM,
    Response.json({ message: 'private-answer' }, { status: 400 }),
  )

  // Act + Assert
  await expect(
    submitChrome({ env, isDryRun: false, zipPath, request }),
  ).rejects.toThrow(
    new Error(
      'Package upload, which needs a higher version than the store has: HTTP 400',
    ),
  )
})

// Value: protects=the release of a new version; fails_when=the ZIP or the submission goes to another address or in another form; no_claim=what the review decides.
test('a new version is uploaded as it is, and then submitted for its review', async () => {
  // Arrange
  const zipPath = await writeZip()
  const request = fakeStore(
    TOKEN,
    ITEM,
    { uploadState: 'SUCCEEDED' },
    { state: 'PENDING_REVIEW' },
  )

  // Act
  await submitChrome({ env, isDryRun: false, zipPath, request, log: vi.fn() })

  // Assert
  expect(asked(request).slice(2)).toEqual([
    'https://chromewebstore.googleapis.com/upload/v2/publishers/publisher-123/items/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:upload',
    'https://chromewebstore.googleapis.com/v2/publishers/publisher-123/items/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:publish',
  ])
  expect(request.mock.calls[2]![1]).toMatchObject({
    method: 'POST',
    headers: {
      Authorization: 'Bearer new-token',
      'Content-Type': 'application/zip',
    },
    body: Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  })
  expect(request.mock.calls[3]![1].body).toBe(
    '{"publishType":"DEFAULT_PUBLISH"}',
  )
})

// Value: protects=the item and the secrets; fails_when=anything is sent although a secret is missing or has another form; no_claim=secrets that look right and are wrong, which the dry run tells.
test.each([
  [
    'CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL',
    '',
    'Missing CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL',
  ],
  [
    'CHROME_SERVICE_ACCOUNT_PRIVATE_KEY',
    '  ',
    'Missing CHROME_SERVICE_ACCOUNT_PRIVATE_KEY',
  ],
  [
    'CHROME_SERVICE_ACCOUNT_PRIVATE_KEY',
    'no-key',
    'Authentication: invalid CHROME_SERVICE_ACCOUNT_PRIVATE_KEY',
  ],
  ['CHROME_PUBLISHER_ID', '', 'Missing CHROME_PUBLISHER_ID'],
  [
    'CHROME_PUBLISHER_ID',
    'publisher/other',
    'Invalid Chrome Store publisher or extension ID',
  ],
  ['CHROME_EXTENSION_ID', '', 'Missing CHROME_EXTENSION_ID'],
  [
    'CHROME_EXTENSION_ID',
    'no-extension',
    'Invalid Chrome Store publisher or extension ID',
  ],
])('with %s as "%s" nothing is sent', async (name, value, message) => {
  // Arrange
  const request = fakeStore()
  const zipPath = await writeZip()

  // Act + Assert
  await expect(
    submitChrome({
      env: { ...env, [name]: value },
      isDryRun: false,
      zipPath,
      request,
    }),
  ).rejects.toThrow(message)
  expect(request).not.toHaveBeenCalled()
})

// Value: protects=the store from a submission that nobody wanted; fails_when=a workflow that does not say clearly what it wants goes on; no_claim=the workflow itself.
test.each([undefined, '', 'True', 'yes'])(
  'with DRY_RUN as %j the script stops and says why',
  (value) => {
    // Act
    const { status, stderr, stdout } = spawnSync(
      process.execPath,
      [join(__dirname, 'submit-chrome.mjs'), '--zip', 'missing.zip'],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          ...(value !== undefined && { DRY_RUN: value }),
        },
      },
    )

    // Assert
    expect(status).toBe(1)
    expect(stderr).toBe('DRY_RUN has to be true or false\n')
    expect(stdout).toBe('')
  },
)

// Value: protects=the key and the token; fails_when=an answer of Google or an error of the connection reaches the log, or the run goes on after it; no_claim=what GitHub hides by itself.
test.each([
  {
    what: 'Google refuses the key',
    answer: Response.json({ message: 'private-answer' }, { status: 400 }),
    message: 'Authentication: HTTP 400',
  },
  {
    what: 'the connection breaks',
    answer: new Error('private-answer'),
    message: 'Authentication: request failed or timed out',
  },
  {
    what: 'the answer is no JSON',
    answer: new Response('private-answer'),
    message: 'Authentication: invalid JSON response',
  },
  {
    what: 'there is no token in the answer',
    answer: { token_type: 'Bearer' },
    message: 'Authentication: missing bearer token',
  },
  {
    what: 'the token is of another kind',
    answer: { access_token: 'private-answer', token_type: 'Basic' },
    message: 'Authentication: missing bearer token',
  },
])(
  'when $what, the run stops and repeats nothing of it',
  async ({ answer, message }) => {
    // Arrange
    const request = fakeStore(answer)

    // Act + Assert
    await expect(
      submitChrome({ env, isDryRun: false, request }),
    ).rejects.toThrow(new Error(message))
    expect(request).toHaveBeenCalledTimes(1)
  },
)

// Value: protects=signing in, and the new token in a public log; fails_when=Google gets other claims, the key with its line breaks as letters is refused, or the token is shown before it is hidden; no_claim=that GitHub hides it.
test.each([
  { how: 'with line breaks', key: privateKey },
  {
    how: 'as it stands in the JSON file',
    key: privateKey.replace(/\n/g, '\\n'),
  },
])(
  'a key $how signs in, and the log hides the new token first',
  async ({ key }) => {
    // Arrange
    const request = fakeStore(
      { access_token: 'private%token\r\nnext', token_type: 'Bearer' },
      ITEM,
    )
    const log = vi.fn()

    // Act
    await submitChrome({
      env: {
        ...env,
        CHROME_SERVICE_ACCOUNT_PRIVATE_KEY: key,
        GITHUB_ACTIONS: 'true',
      },
      isDryRun: true,
      request,
      log,
    })

    // Assert
    const [head, claims, signature] = sentAssertion(request) as [
      string,
      string,
      string,
    ]
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    })
    const claimed = JSON.parse(Buffer.from(claims, 'base64url').toString()) as {
      iat: number
      exp: number
    }
    expect(claimed).toMatchObject({
      iss: 'account-of-the-test',
      scope: 'https://www.googleapis.com/auth/chromewebstore',
      aud: 'https://oauth2.googleapis.com/token',
    })
    expect(claimed.exp - claimed.iat).toBe(3600)
    expect(
      createVerify('RSA-SHA256')
        .update(`${head}.${claims}`)
        .verify(publicKey, signature, 'base64url'),
    ).toBe(true)
    expect(log.mock.calls[0]).toEqual(['::add-mask::private%25token%0D%0Anext'])
    expect(log.mock.invocationCallOrder[0]).toBeLessThan(
      request.mock.invocationCallOrder[1]!,
    )
  },
)

// Value: protects=the other items of the publisher, which the same account reaches; fails_when=an upload goes to an item that the store names differently; no_claim=none beyond protects.
test('an answer about another item stops the run before the upload', async () => {
  // Arrange
  const request = fakeStore(TOKEN, {
    ...ITEM,
    itemId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  })

  // Act + Assert
  await expect(submitChrome({ env, isDryRun: false, request })).rejects.toThrow(
    'Store access: response does not match the configured item',
  )
  expect(request).toHaveBeenCalledTimes(2)
})

test('a version that waits for its review is not replaced', async () => {
  // Arrange
  const request = fakeStore(TOKEN, {
    ...ITEM,
    submittedItemRevisionStatus: { state: 'PENDING_REVIEW' },
  })

  // Act + Assert
  await expect(submitChrome({ env, isDryRun: false, request })).rejects.toThrow(
    'An existing Chrome Store submission is still pending review',
  )
  expect(request).toHaveBeenCalledTimes(2)
})

// Value: protects=an upload of the right file; fails_when=a missing file or something else than a ZIP is sent; no_claim=what is in the ZIP, which storePackage covers.
test('without a ZIP nothing is uploaded', async () => {
  // Arrange
  const wrongZip = await writeZip('download failed')

  for (const [zipPath, message] of [
    [undefined, 'Missing Chrome ZIP path'],
    [`${wrongZip}.gone`, 'ENOENT'],
    [wrongZip, 'Invalid Chrome ZIP file'],
  ] as const) {
    const request = fakeStore(TOKEN, ITEM)

    // Act + Assert
    await expect(
      submitChrome({ env, isDryRun: false, zipPath, request }),
    ).rejects.toThrow(message)
    expect(request).toHaveBeenCalledTimes(2)
  }
})

// Value: protects=a package that the store still reads; fails_when=it is submitted before the store has read it; no_claim=how long the store needs.
test('a package is submitted after the store has read it', async () => {
  // Arrange
  const zipPath = await writeZip()
  const wait = vi.fn(async () => undefined)
  const request = fakeStore(
    TOKEN,
    ITEM,
    { uploadState: 'IN_PROGRESS' },
    { lastAsyncUploadState: 'SUCCEEDED' },
    { state: 'PENDING_REVIEW' },
  )

  // Act
  await submitChrome({
    env,
    isDryRun: false,
    zipPath,
    request,
    wait,
    log: vi.fn(),
  })

  // Assert
  expect(wait.mock.calls).toEqual([[5000]])
  expect(asked(request).slice(3)).toEqual([
    'https://chromewebstore.googleapis.com/v2/publishers/publisher-123/items/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:fetchStatus',
    'https://chromewebstore.googleapis.com/v2/publishers/publisher-123/items/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:publish',
  ])
})

// Value: protects=the review from a broken package; fails_when=one that the store refused, or still reads after five minutes, is submitted; no_claim=none beyond protects.
test.each([
  { how: 'is refused', uploadState: 'FAILED', looks: 0 },
  { how: 'is never read to the end', uploadState: 'IN_PROGRESS', looks: 60 },
])('a package that $how is not submitted', async ({ uploadState, looks }) => {
  // Arrange
  const zipPath = await writeZip()
  const wait = vi.fn(async () => undefined)
  const request = fakeStore(
    TOKEN,
    ITEM,
    { uploadState },
    ...Array.from({ length: looks }, () => ({
      lastAsyncUploadState: 'IN_PROGRESS',
    })),
  )

  // Act + Assert
  await expect(
    submitChrome({ env, isDryRun: false, zipPath, request, wait }),
  ).rejects.toThrow('Package upload did not complete successfully')
  expect(wait).toHaveBeenCalledTimes(looks)
  expect(asked(request).some((url) => url.endsWith(':publish'))).toBe(false)
})

test('a submission that the store does not take fails the run', async () => {
  // Arrange
  const zipPath = await writeZip()
  const request = fakeStore(
    TOKEN,
    ITEM,
    { uploadState: 'SUCCEEDED' },
    { state: 'REJECTED' },
  )
  const log = vi.fn()

  // Act + Assert
  await expect(
    submitChrome({ env, isDryRun: false, zipPath, request, log }),
  ).rejects.toThrow('Review submission was not accepted')
  expect(log).not.toHaveBeenCalled()
})
