import { execFile, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { expect, inject, test } from 'vitest'

import { writeAddress } from './database'
import { startWebsite } from './website'

const REPOSITORY = join(import.meta.dirname, '../../../..')
const OWN_NAME = `corelive_e2e_${process.pid}_0123abcd`

test.for([
  ['the one for development', 'localhost:5491', 'corelive'],
  ['one whose name is only alike', 'localhost:5491', 'corelive_e2e'],
  ['one of another run', 'localhost:5491', 'corelive_e2e_1_0123abcd'],
  ['one on another port', 'localhost:5432', OWN_NAME],
  ['one on another server', 'db.example.com:5491', OWN_NAME],
  // PostgreSQL's own programs follow this host.
  ['a second server', 'localhost:5491', `${OWN_NAME}?host=db.example.com`],
])(
  'the tests refuse a database that is not their own: %s',
  async ([, server = '', name = '']) => {
    await expect(
      // Nothing stays open when it is not refused.
      startWebsite(writeAddress(server, name), 'http://127.0.0.1:1').then(
        (website) => website.stop(),
      ),
    ).rejects.toThrow('only on a database that they have made themselves')
  },
)

test('the built website has no word of the server for tests', () => {
  const search = (words: string): string =>
    spawnSync(
      'grep',
      [
        // What a build keeps for the next one, and what `pnpm dev` has made, is no part of the website.
        ...['-rlE', '--exclude-dir=cache', '--exclude-dir=dev'],
        ...[words, join(REPOSITORY, 'apps/web/.next')],
      ],
      { encoding: 'utf8' },
    ).stdout

  expect(search('What you finish stays')).not.toBe('')
  // Each file of the server has one of these words.
  expect(search('E2E_INTERNET|E2E tests|web/e2e/')).toBe('')
})

test('no public page is wider than its window, in Chromium and WebKit', async () => {
  const { stdout } = await promisify(execFile)(
    'pnpm',
    ['--silent', 'qa:widths', inject('website'), inject('internet')],
    { cwd: REPOSITORY },
    // With a problem it ends with an error, which has the list too.
  ).catch((error: { stdout: string }) => error)

  expect(stdout).toMatch(/^\d+ pages, .* 0 problems\.\n$/)
}, 180_000)
