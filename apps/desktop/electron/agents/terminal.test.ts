/** @fileoverview Asking a shell and running a program, with the real shells of the machine. */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { askLoginShell, findCommand, runProgram, toShellLine } from './terminal'

vi.setConfig({ testTimeout: 60_000 })

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'corelive-terminal-'))
})
afterEach(async () => rm(home, { recursive: true, force: true }))

/** Each shell with its start file and its way to set a value. The Linux of the CI has only bash. */
const SHELLS = (
  [
    ['/bin/zsh', '.zshrc', 'export PATH=', 'export CODEX_HOME='],
    ['/bin/bash', '.bash_profile', 'export PATH=', 'export CODEX_HOME='],
    ['/bin/tcsh', '.cshrc', 'setenv PATH ', 'setenv CODEX_HOME '],
  ] as const
).filter(([shell]) => existsSync(shell))

// Value: protects=the PATH that a person set in the file of an interactive shell; fails_when=a real shell gets the question wrong; no_claim=fish and other shells that are not on every Mac.
test.each(SHELLS)(
  '%s answers with the values that its start file %s sets',
  async (shell, file, path, codexHome) => {
    // Arrange
    await writeFile(
      join(home, file),
      `echo "hello $HOME"\n${path}"/a folder/bin:/usr/bin:/bin"\n${codexHome}"/it's mine"\n`,
    )

    // Act
    const answer = await askLoginShell(shell, ['PATH', 'CODEX_HOME', 'NONE'], {
      cwd: home,
      env: { HOME: home, PATH: '/usr/bin:/bin' },
      limitMs: 30_000,
    })

    // Assert
    expect(answer).toEqual({
      PATH: '/a folder/bin:/usr/bin:/bin',
      CODEX_HOME: "/it's mine",
      NONE: '',
    })
  },
)

// Value: protects=the look at Settings with a shell that does not answer; fails_when=the call rejects, waits for ever or invents a value; no_claim=none beyond protects.
test.each([
  ['ends early', '#!/bin/sh\necho only this\n'],
  ['hangs', '#!/bin/sh\nsleep 600\n'],
  ['is not there', null],
])('a shell that %s gives no answer', async (_name, text) => {
  // Arrange
  const shell = join(home, 'shell')
  if (text !== null) await writeFile(shell, text, { mode: 0o755 })

  // Act
  const answer = await askLoginShell(shell, ['PATH'], {
    cwd: home,
    env: { HOME: home, PATH: '/usr/bin:/bin' },
    limitMs: 3_000,
  })

  // Assert
  expect(answer).toBeNull()
})

// Value: protects=the answer of a shell that starts something in the background; fails_when=CoreLive waits until that ends; no_claim=none beyond protects.
test('a program that leaves something running still counts as ended', async () => {
  // Arrange
  const options = { cwd: home, env: { PATH: '/usr/bin:/bin' }, limitMs: 30_000 }

  // Act
  const result = await runProgram(
    '/bin/sh',
    // It runs longer than the time limit, so waiting for it would end in a timeout.
    ['-c', 'sleep 50 & echo done; exit 3'],
    options,
  )

  // Assert
  expect(result).toEqual({
    end: 'exit',
    code: 3,
    output: 'done\n',
    errors: '',
  })
})

// Value: protects=which program runs; fails_when=a folder, a file that nobody may start, or a relative folder is taken; no_claim=none beyond protects.
test('only a program in a full path counts as an installed command', async () => {
  // Arrange
  await writeFile(join(home, 'agent'), 'text', { mode: 0o644 })

  // Act
  const found = await findCommand('sh', ['', '.', '/nowhere', '/bin'])
  const text = await findCommand('agent', [home])
  const folder = await findCommand('bin', ['/usr'])

  // Assert
  expect(found).toBe('/bin/sh')
  expect(text).toBeNull()
  expect(folder).toBeNull()
})

// Value: protects=the command that a person pastes into Terminal; fails_when=the shell reads another word than the one that was meant; no_claim=none beyond protects.
test('a pasted command keeps every word as it is', () => {
  // Arrange
  const words = ['mcp', 'add', '--', `/It's "my" $HOME/a b`, 'x']
  const print = [process.execPath, '-p', 'process.argv.slice(1).join("|")']

  // Act
  const line = toShellLine(words)
  // Node keeps the first "--" for itself.
  const read = execFileSync(
    '/bin/sh',
    ['-c', toShellLine([...print, '--', ...words])],
    {
      encoding: 'utf8',
    },
  )

  // Assert
  expect(line).toBe(`mcp add -- '/It'\\''s "my" $HOME/a b' x`)
  expect(read).toBe(`mcp|add|--|/It's "my" $HOME/a b|x\n`)
})

// Value: protects=a look at agents when one command is no real program; fails_when=the call rejects, because then the whole list fails; no_claim=none beyond protects.
// Linux hands such a file to a shell instead.
test.runIf(process.platform === 'darwin')(
  'a file that macOS cannot start counts as not started',
  async () => {
    // Arrange
    const file = join(home, 'agent')
    await writeFile(file, 'echo there is no line that names a shell\n', {
      mode: 0o755,
    })

    // Act
    const result = await runProgram(file, ['mcp'], {
      cwd: home,
      env: { PATH: '/usr/bin:/bin' },
      limitMs: 30_000,
    })

    // Assert
    expect(result).toEqual({ end: 'not-started' })
  },
)
