import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { inject, test as base } from 'vitest'

import { CoreLive } from './CoreLive'

/** The Mac of one test: an empty home folder, and the CoreLive that was opened last. */
class Mac {
  private app: CoreLive | null = null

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
    this.app = await CoreLive.open(inject('program'), this.home)
    await this.app.note.click()
    return this.app
  }

  /** Keeps what somebody needs to understand a failure: the log of the app and a picture of each window.
   * @example await mac.keepEvidence('failures/a-line-is-finished')
   */
  async keepEvidence(folder: string): Promise<void> {
    mkdirSync(folder, { recursive: true })
    copyFileSync(join(this.home, 'app.log'), join(folder, 'app.log'))
    await this.app?.takePictures(folder)
  }

  /** Quits CoreLive when the test did not.
   * @example await mac.shutDown()
   */
  async shutDown(): Promise<void> {
    await this.app?.end()
  }
}

/** A test with a Mac of its own.
 * @example test('a line is finished', async ({ mac }) => { const app = await mac.openCoreLive() })
 */
export const test = base.extend('mac', async ({ task }, { onCleanup }) => {
  const home = mkdtempSync(join(tmpdir(), 'corelive-mac-'))
  mkdirSync(join(home, 'Documents'))
  const mac = new Mac(home)
  onCleanup(async () => {
    try {
      if (task.result?.state === 'fail')
        await mac.keepEvidence(
          join(
            import.meta.dirname,
            'failures',
            task.name.replaceAll(/\W+/g, '-'),
          ),
        )
    } finally {
      await mac
        .shutDown()
        .finally(() => rmSync(home, { recursive: true, force: true }))
    }
  })
  return mac
})
