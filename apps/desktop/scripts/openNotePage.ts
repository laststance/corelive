import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type {
  OfflineCompletion,
  OfflineWorkspaceView,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import {
  type CDPSession,
  chromium,
  type Locator,
  type Page,
} from 'playwright-core'

const desktop = resolve(import.meta.dirname, '..')

/** Tells whether `pnpm electron:build:ts` has run, which {@link openNotePage} needs.
 * @example describe.skipIf(!isEditorBuilt)('the note in Chromium', () => {})
 */
export const isEditorBuilt = existsSync(
  resolve(desktop, 'dist-electron/renderer/index.html'),
)

type Rows = OfflineWorkspaceView['draft']['rows']
/** The stand-in of the updater, which `qa-offline-editor.ts` puts into the page. */
interface UpdateFixture {
  __offlineFixture: {
    update: { send: (step: string | null) => void; calls: string[] }
  }
}

/** The note of the built LiveEditor in a real Chromium, with what a test does there and looks at. */
export interface NotePage {
  page: Page
  note: Locator
  /** For text that no key writes, such as dictation. */
  session: CDPSession
  /** Empties the note and puts a text into it at once. */
  write: (text: string) => Promise<void>
  select: (start: number, end?: number) => Promise<void>
  caret: () => Promise<number[]>
  text: () => Promise<string>
  /** Presses one key after the other. */
  press: (...keys: string[]) => Promise<void>
  /** Presses Command+Return in the first row that has these words, and waits for the answer. */
  finish: (words: string) => Promise<void>
  /** The words of all lines that Details lists, the newest first. */
  titles: () => Promise<string[]>
  /** The saved rows: their text, and the record that each one belongs to. */
  rows: () => Promise<Rows>
  /** Changes the saved note from outside, as the tools of an agent do. */
  changeByAgent: (change: (rows: Rows) => Rows) => Promise<void>
  /** Pastes a text, from a clipboard that only this browser has. */
  paste: (text: string) => Promise<void>
  /** Sends a command as the tools of an agent do. It gets what the workspace knows, the newest line first. */
  command: (
    build: (known: {
      commandId: string
      completions: OfflineCompletion[]
      categories: OfflineWorkspaceView['categories']
    }) => WorkspaceCommand,
  ) => Promise<void>
  /** Changes the stand-in of the main process, for example how late it answers. */
  control: (input: Record<string, unknown>) => Promise<void>
  /** Takes the next step of an update, as main does by itself. */
  sendUpdate: (
    step:
      'available' | 'downloading' | 'ready' | 'restarting' | 'failed' | null,
  ) => Promise<void>
  /** What the line of the update asked main for, in order. */
  updateCalls: () => Promise<string[]>
  close: () => Promise<void>
}

/**
 * Opens the built LiveEditor with a workspace of its own in headless Chromium.
 *
 * The keys, the selection and the undo history are those of the browser, which no test in happy-dom has.
 * The tests of finished lines and of the keys around them call it once for all their cases.
 * @returns The note, and what a test does there.
 * @throws When the fixture ends early, for example without a build.
 * @example const { write, press, text, close } = await openNotePage()
 */
export async function openNotePage(): Promise<NotePage> {
  // Another test counts what the fixtures leave in the usual folder.
  const scratch = mkdtempSync(join(tmpdir(), 'corelive-note-page-'))
  const child = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      'scripts/qa-offline-editor.ts',
      '--fixture',
      'local-only',
    ],
    {
      cwd: desktop,
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, TMPDIR: scratch },
    },
  )
  const url = await new Promise<string>((found, failed) => {
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => {
      output += String(chunk)
      const answer = /"url":"([^"]+)"/.exec(output)?.[1]
      if (answer) found(answer)
    })
    child.once('exit', () => failed(new Error('The fixture ended early')))
  })
  const browser = await chromium.launch({ channel: 'chromium' })
  const page = await browser.newPage({ viewport: { width: 480, height: 640 } })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(url).origin,
  })
  await page.goto(url)
  const note = page.getByRole('textbox', { name: 'Write one thing' })
  await note.waitFor()
  const session = await page.context().newCDPSession(page)
  const text = async (): Promise<string> => note.inputValue()
  const press = async (...keys: string[]): Promise<void> => {
    for (const key of keys) await page.keyboard.press(key)
  }
  const select = async (start: number, end = start): Promise<void> => {
    await note.evaluate(
      (field: HTMLTextAreaElement, range) => {
        field.focus()
        field.setSelectionRange(range[0]!, range[1]!)
      },
      [start, end],
    )
    // React hears of a selection that a script made only with the next key that comes up.
    await page.keyboard.press('Shift')
  }
  const rows = async (): Promise<Rows> =>
    page.evaluate(async () => {
      const snapshot = await window.liveEditorAPI!.workspace!.snapshot()
      return snapshot.phase === 'ready' ? snapshot.workspace.draft.rows : []
    })
  const command: NotePage['command'] = async (build): Promise<void> => {
    const known = await page.evaluate(async () => {
      const { workspace } = window.liveEditorAPI!
      const snapshot = await workspace!.snapshot()
      if (snapshot.phase !== 'ready') throw new Error('The note is not ready')
      const { generation } = snapshot
      const history = await workspace!.undoHistory(generation, 0, 100, '')
      return {
        completions: history.completions,
        categories: snapshot.workspace.categories,
      }
    })
    const reason = await page.evaluate(
      async (input) => {
        const { workspace } = window.liveEditorAPI!
        const { generation } = await workspace!.snapshot()
        const result = await workspace!.command(generation, input)
        return result.ok ? null : result.reason
      },
      build({ ...known, commandId: randomUUID() }),
    )
    if (reason) throw new Error(`The workspace refused: ${reason}`)
  }
  // Without a second category there is no other note to go to.
  await command(({ commandId }) => ({
    type: 'categoryCreate',
    commandId,
    categoryId: randomUUID(),
    name: 'Home',
    color: 'blue',
    parentId: null,
  }))
  await command(({ commandId, categories }) => ({
    type: 'select',
    commandId,
    categoryId: categories[0]!.id,
  }))
  return {
    page,
    note,
    command,
    paste: async (pasted): Promise<void> => {
      await page.evaluate(
        async (words) => navigator.clipboard.writeText(words),
        pasted,
      )
      await press('Meta+v')
    },
    session,
    text,
    press,
    select,
    rows,
    write: async (written): Promise<void> => {
      await note.click()
      await press('Meta+a', 'Backspace')
      await page.keyboard.insertText(written)
      if ((await text()) !== written) throw new Error('The note has other text')
    },
    caret: async () =>
      note.evaluate((field: HTMLTextAreaElement) => [
        field.selectionStart,
        field.selectionEnd,
      ]),
    finish: async (words): Promise<void> => {
      const place = `\n${await text()}\n`.indexOf(`\n${words}\n`)
      if (place < 0) throw new Error(`No open line says "${words}"`)
      await select(place + words.length)
      await press('Meta+Enter')
      await page.waitForFunction(
        ([at, finished]) =>
          document.querySelector('textarea')?.value.startsWith(finished, at),
        [place, `- [x] ${words}`] as const,
      )
    },
    titles: async () =>
      page.evaluate(async () => {
        const { workspace } = window.liveEditorAPI!
        const { generation } = await workspace!.snapshot()
        const history = await workspace!.undoHistory(generation, 0, 100, '')
        return history.completions.map(({ title }) => title)
      }),
    changeByAgent: async (change): Promise<void> => {
      const changed = change(await rows())
      await page.evaluate(async (next) => {
        const { workspace } = window.liveEditorAPI!
        const snapshot = await workspace!.snapshot()
        if (snapshot.phase !== 'ready') return
        const { selectedCategoryId, draft } = snapshot.workspace
        await workspace!.command(snapshot.generation, {
          type: 'save',
          commandId: crypto.randomUUID(),
          categoryId: selectedCategoryId,
          baseRevision: draft.revision,
          rows: next,
        } satisfies WorkspaceCommand)
      }, changed)
      await page.waitForFunction(
        (saved) => document.querySelector('textarea')?.value === saved,
        changed.map((row) => row.text).join('\n'),
      )
    },
    control: async (input): Promise<void> =>
      page.evaluate(async (body) => {
        await fetch('/control', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      }, input),
    sendUpdate: async (step): Promise<void> =>
      page.evaluate((next) => {
        ;(window as unknown as UpdateFixture).__offlineFixture.update.send(next)
      }, step),
    updateCalls: async (): Promise<string[]> =>
      page.evaluate(
        () =>
          (window as unknown as UpdateFixture).__offlineFixture.update.calls,
      ),
    close: async (): Promise<void> => {
      await browser.close()
      child.kill('SIGTERM')
      rmSync(scratch, { recursive: true, force: true })
    },
  }
}
