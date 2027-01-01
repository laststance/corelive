// fallow-ignore-file duplicate-export -- each kind of test has its own fixtures under this name
// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `mac`
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { inject, test as base, type TestContext } from 'vitest'

import { CoreLive, waitFor, type Network } from './CoreLive'

/** The Mac of one test: an empty home folder, and the CoreLive that was opened last. */
export class Mac {
  /** A test can run out of time while CoreLive still starts, so this waits for it. */
  private opening: Promise<CoreLive> | null = null

  /** The test has ended, and nobody would quit another CoreLive. */
  private isPutAway = false

  constructor(private readonly home: string) {}

  /** Names a file in the folder Documents of this Mac.
   * @example writeFileSync(mac.document('list.txt'), 'Bread')
   */
  document(name: string): string {
    return join(this.home, 'Documents', name)
  }

  /** Puts the files of a published version on this Mac, as if the person had used it until now.
   * @param version - A folder in `older-versions`.
   * @example mac.useDataOf('0.35.0')
   */
  useDataOf(version: string): void {
    cpSync(
      join(import.meta.dirname, 'older-versions', version),
      join(this.home, 'data'),
      { recursive: true },
    )
  }

  /** Puts everything of another Mac on this one, as Migration Assistant does. CoreLive must be closed on both.
   * @example await newMac.copyFrom(mac)
   */
  async copyFrom(other: Mac): Promise<void> {
    // Helpers of Chromium can still write for a moment, and then a file goes away during the copy.
    await waitFor(async () =>
      cpSync(join(other.home, 'data'), join(this.home, 'data'), {
        recursive: true,
      }),
    )
  }

  /** Opens CoreLive with the caret in the note. What was written on this Mac before is there again.
   * @param network - The server for the E2E tests of the website. Without it, this Mac has no connection.
   * @example const app = await mac.openCoreLive()
   */
  async openCoreLive(network?: Network): Promise<CoreLive> {
    // A test that ran out of time goes on by itself.
    if (this.isPutAway) throw new Error('The test has ended.')
    this.opening = CoreLive.open(inject('program'), this.home, network)
    const app = await this.opening
    await app.startWriting()
    return app
  }

  /** Ends the test: keeps the evidence of a failure, quits CoreLive, and removes the home folder.
   * @param failures - Where the log of the app and a picture of each window go.
   * @param hasFailed - Whether the test has failed already.
   * @throws When CoreLive does not end as it should, which fails the test too.
   * @example await mac.putAway('failures/a-line-is-finished', false)
   */
  async putAway(failures: string, hasFailed: boolean): Promise<void> {
    this.isPutAway = true
    const app = await this.opening?.catch(() => null)
    const keepEvidence = async (): Promise<void> => {
      mkdirSync(failures, { recursive: true })
      await app?.takePictures(failures)
      // A program that never started has no log.
      if (this.opening)
        copyFileSync(join(this.home, 'app.log'), join(failures, 'app.log'))
    }
    try {
      if (hasFailed) await keepEvidence()
      await app?.end().catch(async (error: unknown) => {
        await keepEvidence()
        throw error
      })
    } finally {
      app?.kill()
      // Helpers of Chromium can still write for a moment.
      rmSync(this.home, { recursive: true, force: true, maxRetries: 5 })
    }
  }
}

/** Makes the Mac of a test, and puts it away when the test has ended.
 * @param name - Ends the name of its folder with the evidence of a failure, when a test has two Macs.
 * @example test.extend('otherMac', makeMac('-other-mac'))
 */
export const makeMac =
  (name = '') =>
  async (
    { task }: TestContext,
    { onCleanup }: { onCleanup: (putAway: () => Promise<void>) => void },
  ): Promise<Mac> => {
    const home = mkdtempSync(join(tmpdir(), 'corelive-mac-'))
    mkdirSync(join(home, 'Documents'))
    const mac = new Mac(home)
    const title = task.name.replaceAll(/\W+/g, '-') + name
    onCleanup(async () =>
      mac.putAway(
        join(import.meta.dirname, 'failures', title),
        task.result?.state === 'fail',
      ),
    )
    return mac
  }

/** A test with a Mac of its own.
 * @example test('a line is finished', async ({ mac }) => { const app = await mac.openCoreLive() })
 */
export const test = base.extend('mac', makeMac())

declare module 'vitest' {
  export interface ProvidedContext {
    /** The program of the hidden copy. */
    program: string
  }
}
