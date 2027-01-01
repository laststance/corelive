import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { beforeAll, expect, onTestFinished, test, vi } from 'vitest'

import {
  answerChrome,
  frameAnswer,
  readMessage,
  serveChrome,
} from './chromeHost'
import { CHROME_EXTENSION_ORIGINS } from './protocol'
import { mcpFailure, mcpSuccess, type McpResult } from './result'
import type { McpCall } from './tools'

const desktop = join(__dirname, '../..')
const WORK = '00000000-0000-4000-8000-000000000001'
const REQUEST = '00000000-0000-4000-8000-0000000000aa'

/** Answers the two tools the helper uses, as the Mac app would. */
function fakeApp(recorded: McpResult = mcpSuccess({})) {
  return vi.fn(async (call: McpCall): Promise<McpResult> =>
    call.name === 'list_categories'
      ? mcpSuccess({
          categories: [
            { categoryId: WORK, path: 'Work', isDefault: true, revision: 3 },
          ],
        })
      : recorded,
  )
}

/** Frames text the way Chrome sends a message. */
function chromeMessage(text: string, length = Buffer.byteLength(text)): Buffer {
  const head = Buffer.alloc(4)
  head.writeUInt32LE(length)
  return Buffer.concat([head, Buffer.from(text)])
}

/** Gives the chunks one after another, as a pipe may. */
async function* chunks(...parts: Buffer[]): AsyncGenerator<Buffer> {
  yield* parts
}

// Value: protects=the list in the popup; fails_when=other data of the workspace reaches Chrome; no_claim=the real list_categories answer, which the run with the packaged helper covers.
test('the extension gets the id, the path and the default mark of each category', async () => {
  // Act
  const answer = await answerChrome('{"type":"categories"}', fakeApp())

  // Assert
  expect(answer).toEqual({
    ok: true,
    categories: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        path: 'Work',
        isDefault: true,
      },
    ],
  })
})

// Value: protects=adding a page; fails_when=the id of the request is not the id of the completion; no_claim=saving, which WorkspaceService covers.
test('a page is recorded under the id of its request', async () => {
  // Arrange
  const app = fakeApp()

  // Act
  const answer = await answerChrome(
    JSON.stringify({
      type: 'add',
      requestId: REQUEST,
      categoryId: WORK,
      title: 'Trees https://example.com/',
    }),
    app,
  )

  // Assert
  expect(answer).toEqual({ ok: true, path: 'Work' })
  expect(app).toHaveBeenLastCalledWith({
    name: 'record_completed_task',
    args: {
      categoryId: '00000000-0000-4000-8000-000000000001',
      title: 'Trees https://example.com/',
      completionId: '00000000-0000-4000-8000-0000000000aa',
    },
  })
})

// Value: protects=a page that was recorded although its answer was lost; fails_when=the popup says that the category is gone, so the writer adds the page twice; no_claim=finding the first one, which WorkspaceArchive covers.
test('a page sent again after its category was deleted counts as added', async () => {
  // Arrange
  const app = fakeApp()

  // Act
  const answer = await answerChrome(
    JSON.stringify({
      type: 'add',
      requestId: REQUEST,
      categoryId: '00000000-0000-4000-8000-0000000000ff',
      title: 'Trees https://example.com/',
    }),
    app,
  )

  // Assert
  expect(answer).toEqual({ ok: true, path: 'your finished lines' })
})

// Value: protects=the reason the popup shows; fails_when=a lost answer looks like a refusal, or the reverse; no_claim=which codes the app sends.
test.each([
  { code: 'result-unavailable', effect: 'unknown', reason: 'result-unknown' },
  { code: 'command-conflict', effect: 'none', reason: 'refused' },
  {
    code: 'category-unavailable',
    effect: 'none',
    reason: 'category-unavailable',
  },
  { code: 'owner-unavailable', effect: 'none', reason: 'app-unavailable' },
] as const)(
  'the answer $code becomes $reason',
  async ({ code, effect, reason }) => {
    // Arrange
    const app = fakeApp(
      mcpFailure('record_completed_task', code, effect, 'Try again.'),
    )

    // Act
    const answer = await answerChrome(
      JSON.stringify({
        type: 'add',
        requestId: REQUEST,
        categoryId: WORK,
        title: 'Trees',
      }),
      app,
    )

    // Assert
    expect(answer).toEqual({ ok: false, reason })
  },
)

// Value: protects=the app from anything but the two requests; fails_when=one of these reaches a tool; no_claim=none beyond protects.
test.each([
  'not JSON',
  '{"type":"read_draft"}',
  '{"type":"add","requestId":"1","categoryId":"2","title":"x"}',
  '{"type":"categories","more":true}',
  '{"type":"add","requestId":"00000000-0000-4000-8000-0000000000aa","categoryId":"00000000-0000-4000-8000-000000000001","title":" "}',
  String.raw`{"type":"add","requestId":"00000000-0000-4000-8000-0000000000aa","categoryId":"00000000-0000-4000-8000-000000000001","title":"a\nb"}`,
])('%s is refused before the app is asked', async (message) => {
  // Arrange
  const app = fakeApp()

  // Act
  const answer = await answerChrome(message, app)

  // Assert
  expect(answer).toEqual({ ok: false, reason: 'refused' })
  expect(app).not.toHaveBeenCalled()
})

// Value: protects=reading what Chrome writes; fails_when=a message in several parts or with Japanese text is broken; no_claim=none beyond protects.
test('a message that arrives in parts is put together', async () => {
  // Arrange
  const message = chromeMessage('{"title":"木の育ち方"}')

  // Act
  const text = await readMessage(
    chunks(
      message.subarray(0, 2),
      message.subarray(2, 15),
      message.subarray(15),
    ),
  )

  // Assert
  expect(text).toBe('{"title":"木の育ち方"}')
})

// Value: protects=the helper's memory and its end; fails_when=it waits for or reads a message it will not take; no_claim=none beyond protects.
test('a message of more than 64 KB, or one that ends early, is not read', async () => {
  // Act
  const tooLong = await readMessage(chunks(chromeMessage('{', 64 * 1024 + 1)))
  const endsEarly = await readMessage(chunks(chromeMessage('{"type"', 90)))

  // Assert
  expect({ tooLong, endsEarly }).toEqual({ tooLong: null, endsEarly: null })
})

// Value: protects=the answer's form; fails_when=the length counts characters instead of bytes; no_claim=none beyond protects.
test('an answer starts with its length in bytes', () => {
  // Act
  const answer = frameAnswer({ ok: true, path: '仕事' })

  // Assert
  expect(answer.readUInt32LE(0)).toBe(27)
  expect(answer.subarray(4).toString()).toBe('{"ok":true,"path":"仕事"}')
})

// Value: protects=the only extension that may ask; fails_when=the key in the built manifest and the allowed id no longer belong together; no_claim=how Chrome computes the id, seen in Chrome 154.
test('the allowed extension is the one that the build makes', () => {
  // Arrange
  execFileSync(process.execPath, ['scripts/build-chrome-extension.mjs'], {
    cwd: desktop,
    stdio: 'ignore',
  })
  const { key } = JSON.parse(
    readFileSync(
      join(desktop, 'dist-electron/chrome-extension/manifest.json'),
      'utf8',
    ),
  ) as { key: string }

  // Act
  const id = createHash('sha256')
    .update(Buffer.from(key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (digit) =>
      String.fromCharCode(97 + Number.parseInt(digit, 16)),
    )

  // Assert
  expect(id).toBe('imhjoceiogmonhoghbncoenjhjgbpina')
  expect(CHROME_EXTENSION_ORIGINS).toContain(`chrome-extension://${id}/`)
})

// Value: protects=the writing of a person from every other extension; fails_when=an origin that only looks like one of ours, or none at all, is let in; no_claim=what Chrome itself refuses, which its file for CoreLive decides.
test.each([
  ['another extension', 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/'],
  [
    'an address that begins like the one of the store',
    'chrome-extension://phcabahjpjmhpdbddagjbogkjmiidifp/other',
  ],
  [
    'a website with the id in its name',
    'https://phcabahjpjmhpdbddagjbogkjmiidifp/',
  ],
  ['an empty origin', ''],
  ['no origin', undefined],
])('%s gets no answer', async (_who, origin) => {
  // Arrange
  const exitCode = process.exitCode
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  onTestFinished(() => {
    process.exitCode = exitCode
    write.mockRestore()
  })

  // Act
  await serveChrome(origin === undefined ? [] : [origin])

  // Assert
  expect(process.exitCode).toBe(64)
  expect(write).not.toHaveBeenCalled()
})

const helper = join(desktop, 'dist-electron/mcp-runtime/chrome.cjs')

beforeAll(() => {
  // Always built here, so the test never runs a helper from an older source.
  execFileSync(process.execPath, ['scripts/build-mcp.mjs'], {
    cwd: desktop,
    timeout: 55_000,
  })
}, 60_000)

// Value: protects=the bundled helper's output; fails_when=another extension gets an answer, or anything but one framed answer is written; no_claim=a running app.
test.each([
  { from: 'the folder in the app', id: 'imhjoceiogmonhoghbncoenjhjgbpina' },
  { from: 'the Chrome Web Store', id: 'phcabahjpjmhpdbddagjbogkjmiidifp' },
])(
  'the bundled helper answers the extension from $from with one framed message, and no other extension',
  ({ id }) => {
    // Arrange
    const run = (origin: string): Buffer => {
      try {
        return execFileSync(process.execPath, [helper, origin], {
          input: chromeMessage('{"type":"unknown"}'),
          env: { PATH: process.env.PATH },
          stdio: ['pipe', 'pipe', 'ignore'],
        })
      } catch (error) {
        return (error as { stdout: Buffer }).stdout
      }
    }

    // Act
    const known = run(`chrome-extension://${id}/`)
    const other = run('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/')

    // Assert
    expect(known.subarray(0, 4)).toEqual(Buffer.from([31, 0, 0, 0]))
    expect(known.subarray(4).toString()).toBe('{"ok":false,"reason":"refused"}')
    expect(other).toHaveLength(0)
  },
)
