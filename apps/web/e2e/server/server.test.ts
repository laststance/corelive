import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

import { expect, test } from 'vitest'

import { writeAddress } from './database'
import { startWebsite } from './website'

const OWN_NAME = 'corelive_e2e_0123456789abcdef0123456789abcdef'

test.for([
  ['the one for development', 'localhost:5491', 'corelive'],
  ['one whose name is only alike', 'localhost:5491', 'corelive_e2e'],
  ['one on another port', 'localhost:5432', OWN_NAME],
  ['one on another server', 'db.example.com:5491', OWN_NAME],
  // PostgreSQL's own programs follow this host.
  ['a second server', 'localhost:5491', `${OWN_NAME}?host=db.example.com`],
])(
  'the tests refuse a database that is not their own: %s',
  async ([, server = '', name = '']) => {
    await expect(
      startWebsite(writeAddress(server, name), 'http://127.0.0.1:1'),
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
        ...[words, join(import.meta.dirname, '../../.next')],
      ],
      { encoding: 'utf8' },
    ).stdout

  expect(search('What you finish stays')).not.toBe('')
  expect(search('E2E_INTERNET|corelive_e2e|web/e2e/')).toBe('')
})
