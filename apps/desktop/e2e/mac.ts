import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { inject, test as base } from 'vitest'

import { CoreLive } from './CoreLive'

/** The Mac of one test: an empty home folder, and the CoreLive that was opened last. */
class Mac {
  /** A test can run out of time while CoreLive still starts, so this waits for it. */
  private opening: Promise<CoreLive> | null = null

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

  /** Opens CoreLive with the caret in the note. What was written on this Mac before is there again.
   * @example const app = await mac.openCoreLive()
   */
  async openCoreLive(): Promise<CoreLive> {
    this.opening = CoreLive.open(inject('program'), this.home)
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

/** A test with a Mac of its own.
 * @example test('a line is finished', async ({ mac }) => { const app = await mac.openCoreLive() })
 */
export const test = base.extend('mac', async ({ task }, { onCleanup }) => {
  const home = mkdtempSync(join(tmpdir(), 'corelive-mac-'))
  mkdirSync(join(home, 'Documents'))
  const mac = new Mac(home)
  onCleanup(async () =>
    mac.putAway(
      join(import.meta.dirname, 'failures', task.name.replaceAll(/\W+/g, '-')),
      task.result?.state === 'fail',
    ),
  )
  return mac
})
