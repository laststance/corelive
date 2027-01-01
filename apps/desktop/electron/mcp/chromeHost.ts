/**
 * Answers the CoreLive extension for Chrome, through Chrome's native messaging.
 *
 * Chrome starts `corelive-mcp` with the extension's origin, and `native/mcp/launcher.c` runs this
 * file for it. One process answers one message: four bytes of length, then JSON, in both
 * directions. Anything else on the output would break the answer, so problems go to stderr.
 *
 * @module mcp/chromeHost
 */
import { z } from 'zod'

import { createMcpClient } from './bridgeClient'
import { helperLaunch } from './launcher'
import { CHROME_EXTENSION_ORIGINS } from './protocol'
import type { McpResult } from './result'
import { parseMcpCall, type McpCall } from './tools'

/** Longer requests are refused before they are read. */
const MAX_REQUEST_BYTES = 64 * 1024

const RequestSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('categories') }),
  z.strictObject({
    type: z.literal('add'),
    requestId: z.uuid(),
    categoryId: z.uuid(),
    // The same rule as the tool's own title, so a wrong one is refused with an answer.
    title: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^[^\r\n\0]+$/),
  }),
])

type Answer =
  | {
      ok: true
      categories: { id: string; path: string; isDefault: boolean }[]
    }
  | { ok: true; path: string }
  | {
      ok: false
      reason:
        | 'app-unavailable'
        | 'category-unavailable'
        | 'refused'
        | 'result-unknown'
    }

/** What the app returns from `list_categories`. */
const CategoriesSchema = z.object({
  categories: z.array(
    z.object({
      categoryId: z.string(),
      path: z.string(),
      isDefault: z.boolean(),
    }),
  ),
})

/** Turns a refused call into the short reason the popup knows.
 * @example refusal(result) // => { ok: false, reason: 'category-unavailable' }
 */
function refusal(result: McpResult): Answer {
  const { code, effect } = z
    .object({ code: z.string(), effect: z.string() })
    .catch({ code: '', effect: 'unknown' })
    .parse(result.structuredContent)
  // The app may have saved it: only asking again with the same id can tell.
  if (effect === 'unknown') return { ok: false, reason: 'result-unknown' }
  if (code === 'category-unavailable') return { ok: false, reason: code }
  return {
    ok: false,
    reason: code === 'owner-unavailable' ? 'app-unavailable' : 'refused',
  }
}

/**
 * Answers one request of the extension.
 * @param message - The JSON text Chrome sent.
 * @param call - Runs one tool in the Mac app.
 * @returns The answer for the popup.
 * @example await answerChrome('{"type":"categories"}', owner.call)
 */
export async function answerChrome(
  message: string,
  call: (request: McpCall) => Promise<McpResult>,
): Promise<Answer> {
  let request: z.infer<typeof RequestSchema>
  try {
    request = RequestSchema.parse(JSON.parse(message))
  } catch {
    return { ok: false, reason: 'refused' }
  }
  const listed = await call(parseMcpCall('list_categories', {}))
  if (listed.isError) return refusal(listed)
  const categories = CategoriesSchema.parse(
    listed.structuredContent,
  ).categories.map(({ categoryId, path, isDefault }) => ({
    id: categoryId,
    path,
    isDefault,
  }))
  if (request.type === 'categories') return { ok: true, categories }
  const { categoryId, requestId, title } = request
  const target = categories.find(({ id }) => id === categoryId)
  const added = await call(
    parseMcpCall('record_completed_task', {
      categoryId,
      title,
      completionId: requestId,
    }),
  )
  if (added.isError) return refusal(added)
  // Recorded by an earlier request whose answer was lost, and the category was deleted since.
  return { ok: true, path: target?.path ?? 'your finished lines' }
}

/**
 * Reads the one message Chrome sends.
 * @param input - The process's standard input.
 * @returns The JSON text, or null when the length is not acceptable or the input ends early.
 * @example const message = await readMessage(process.stdin)
 */
export async function readMessage(
  input: AsyncIterable<Buffer>,
): Promise<string | null> {
  let received = Buffer.alloc(0)
  for await (const chunk of input) {
    received = Buffer.concat([received, chunk])
    if (received.length < 4) continue
    // Chrome writes the length in the machine's byte order, which is little-endian on every Mac.
    const length = received.readUInt32LE(0)
    if (length > MAX_REQUEST_BYTES) return null
    if (received.length >= 4 + length)
      return received.subarray(4, 4 + length).toString('utf8')
  }
  return null
}

/** Frames an answer the way Chrome reads it.
 * @example process.stdout.write(frameAnswer({ ok: false, reason: 'refused' }))
 */
export function frameAnswer(answer: Answer): Buffer {
  const body = Buffer.from(JSON.stringify(answer))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(body.length)
  return Buffer.concat([length, body])
}

/** Serves one request of the extension and ends. Anything but a CoreLive extension gets exit code 64 and no answer.
 * @example await serveChrome(process.argv.slice(2))
 */
export async function serveChrome([origin, ...rest]: string[]): Promise<void> {
  // Chrome checks the origin too; this keeps the helper closed when it is started another way.
  if (!origin || !CHROME_EXTENSION_ORIGINS.includes(origin)) {
    process.exitCode = 64
    return
  }
  const message = await readMessage(process.stdin)
  if (message === null) {
    process.stdout.write(frameAnswer({ ok: false, reason: 'refused' }))
    return
  }
  const launch = helperLaunch(rest)
  const owner = createMcpClient(launch.profile, launch.wake)
  try {
    const answer = await answerChrome(message, async (call) => owner.call(call))
    process.stdout.write(frameAnswer(answer))
  } finally {
    owner.close()
  }
}

// Tests import the functions above; only the bundled entry runs them.
if (process.env.VITEST === undefined)
  void serveChrome(process.argv.slice(2)).catch(() => {
    process.stderr.write('CoreLive could not answer the Chrome extension.\n')
    process.exitCode = 1
  })
