/**
 * Sends a new version of the CoreLive extension to the Chrome Web Store, for its review.
 *
 * The workflow `release-chrome-extension.yml` runs it with Node alone, in the one job that has the
 * secrets, so it uses no package. It follows `scripts/submit-chrome.mjs` of laststance/clean-url.
 *
 * The API v2 changes an item that exists. The first version goes up by hand in the dashboard.
 * https://developer.chrome.com/docs/webstore/using-api
 *
 * @example DRY_RUN=true node scripts/submit-chrome.mjs --zip corelive-chrome-1.1.0.zip
 */
import { createSign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const TOKEN_ADDRESS = 'https://oauth2.googleapis.com/token'
const STORE = 'https://chromewebstore.googleapis.com'
const SECRETS = [
  'CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL',
  'CHROME_SERVICE_ACCOUNT_PRIVATE_KEY',
  'CHROME_PUBLISHER_ID',
  'CHROME_EXTENSION_ID',
]
/** How long the store may read a package: 60 looks with 5 seconds between them. */
const LOOKS = 60
const LOOK_AFTER_MS = 5000

/**
 * Asks a Google API. {@link submitChrome} uses it for each request.
 * @param request - `fetch`, or the fake of a test.
 * @param url - The address.
 * @param options - The options of `fetch`.
 * @param stage - What is being done, for the message of a failure.
 * @returns The JSON of the answer.
 * @throws When Google refuses or answers something else. The message never has the text of the
 * answer, because it can repeat what was sent.
 * @example await askGoogle(fetch, url, { headers }, 'Store access')
 */
async function askGoogle(request, url, options, stage) {
  let response
  try {
    response = await request(url, {
      ...options,
      signal: AbortSignal.timeout(60_000),
      redirect: 'error',
    })
  } catch {
    throw new Error(`${stage}: request failed or timed out`)
  }
  if (!response.ok) throw new Error(`${stage}: HTTP ${response.status}`)
  try {
    return await response.json()
  } catch {
    throw new Error(`${stage}: invalid JSON response`)
  }
}

/**
 * Signs the short text that Google changes for an access token, so no token of a person can expire.
 * @param clientEmail - The service account that the dashboard of the store knows.
 * @param privateKey - Its key. A secret that was copied out of the JSON file can have `\n` as two letters.
 * @returns The signed JWT, good for one hour.
 * @throws When the key cannot be read. The message never has the key.
 * @example signIn(env.CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL, privateKey) // => 'eyJhbGciOi...'
 */
function signIn(clientEmail, privateKey) {
  const now = Math.floor(Date.now() / 1000)
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  const claims = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/chromewebstore',
    aud: TOKEN_ADDRESS,
    iat: now,
    exp: now + 3600,
  })}`
  try {
    const key = privateKey.replace(/\\n/g, '\n')
    return `${claims}.${createSign('RSA-SHA256').update(claims).sign(key, 'base64url')}`
  } catch {
    throw new Error(
      'Authentication: invalid CHROME_SERVICE_ACCOUNT_PRIVATE_KEY',
    )
  }
}

/**
 * Says in one line what the store has, for the log of a dry run.
 * @example describe({ name, itemId }) // => 'Submitted: none. Published: none.'
 */
function describe({
  submittedItemRevisionStatus: submitted,
  publishedItemRevisionStatus: published,
  takenDown,
  warned,
}) {
  const say = (revision) =>
    [revision?.state, revision?.distributionChannels?.[0]?.crxVersion]
      .filter(Boolean)
      .join(' ') || 'none'
  return [
    `Submitted: ${say(submitted)}.`,
    `Published: ${say(published)}.`,
    takenDown && 'The store took the item down: look at the dashboard.',
    warned && 'The store warns about the item: look at the dashboard.',
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * Signs in and reads the state of the item. Without `isDryRun` it then uploads the ZIP and submits it.
 *
 * A version that waits for its review is never replaced. After a run that stopped between the upload
 * and the submission, start it again. If the store then refuses the same version, raise it.
 * @param {{
 *   env: Record<string, string | undefined>,
 *   isDryRun: boolean,
 *   zipPath?: string,
 *   request?: (url: string, options: RequestInit) => Promise<Response>,
 *   wait?: (ms: number) => Promise<unknown>,
 *   log?: (line: string) => void,
 * }} options - `env` has the four secrets; `request`, `wait` and `log` are fakes in tests.
 * @returns The state of the item, or the answer to the submission.
 * @throws When a secret is missing, before any request, and when a step fails, before the next one.
 * @example await submitChrome({ env: process.env, isDryRun: true })
 */
export async function submitChrome({
  env,
  isDryRun,
  zipPath,
  request = fetch,
  wait = delay,
  log = (line) => process.stdout.write(`${line}\n`),
}) {
  for (const name of SECRETS)
    if (!env[name]?.trim()) throw new Error(`Missing ${name}`)
  if (
    !/^[\w-]+$/.test(env.CHROME_PUBLISHER_ID) ||
    !/^[a-p]{32}$/.test(env.CHROME_EXTENSION_ID)
  )
    throw new Error('Invalid Chrome Store publisher or extension ID')
  const item = `publishers/${env.CHROME_PUBLISHER_ID}/items/${env.CHROME_EXTENSION_ID}`

  const token = await askGoogle(
    request,
    TOKEN_ADDRESS,
    {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signIn(
          env.CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL,
          env.CHROME_SERVICE_ACCOUNT_PRIVATE_KEY,
        ),
      }),
    },
    'Authentication',
  )
  if (
    typeof token.access_token !== 'string' ||
    !token.access_token ||
    token.token_type !== 'Bearer'
  )
    throw new Error('Authentication: missing bearer token')
  // GitHub hides its secrets in the log, and this token is a new one.
  if (env.GITHUB_ACTIONS === 'true')
    log(
      `::add-mask::${token.access_token.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`,
    )
  const headers = { Authorization: `Bearer ${token.access_token}` }

  const readStatus = async (stage) =>
    askGoogle(request, `${STORE}/v2/${item}:fetchStatus`, { headers }, stage)
  const status = await readStatus('Store access')
  if (status.name !== item || status.itemId !== env.CHROME_EXTENSION_ID)
    throw new Error('Store access: response does not match the configured item')
  if (isDryRun) {
    log(`Signed in to the Chrome Web Store. ${describe(status)}`)
    return status
  }
  if (status.submittedItemRevisionStatus?.state === 'PENDING_REVIEW')
    throw new Error(
      'An existing Chrome Store submission is still pending review',
    )

  if (!zipPath) throw new Error('Missing Chrome ZIP path')
  const zip = await readFile(zipPath)
  if (zip.toString('latin1', 0, 2) !== 'PK')
    throw new Error('Invalid Chrome ZIP file')
  const upload = await askGoogle(
    request,
    `${STORE}/upload/v2/${item}:upload`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/zip' },
      body: zip,
    },
    'Package upload, which needs a higher version than the store has',
  )
  let state = upload.uploadState
  for (let look = 0; state === 'IN_PROGRESS' && look < LOOKS; look += 1) {
    await wait(LOOK_AFTER_MS)
    state = (await readStatus('Upload status')).lastAsyncUploadState
  }
  if (state !== 'SUCCEEDED')
    throw new Error('Package upload did not complete successfully')

  const submission = await askGoogle(
    request,
    `${STORE}/v2/${item}:publish`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }),
    },
    'Review submission',
  )
  if (
    !['PENDING_REVIEW', 'PUBLISHED', 'PUBLISHED_TO_TESTERS'].includes(
      submission.state,
    )
  )
    throw new Error('Review submission was not accepted')
  log(
    `Chrome Store submission accepted: ${submission.state}. Approval and public availability are separate.`,
  )
  return submission
}

/**
 * Reads from `DRY_RUN` whether only to look.
 * @throws For anything but `true` and `false`, so a wrong name in the workflow never submits.
 * @example readDryRun('true') // => true
 */
export function readDryRun(value) {
  if (value !== 'true' && value !== 'false')
    throw new Error('DRY_RUN has to be true or false')
  return value === 'true'
}

// A test imports the functions above, and only the workflow submits.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    const zipAt = process.argv.indexOf('--zip')
    await submitChrome({
      env: process.env,
      isDryRun: readDryRun(process.env.DRY_RUN),
      zipPath: zipAt < 0 ? undefined : process.argv[zipAt + 1],
    })
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
