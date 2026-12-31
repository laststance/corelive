/**
 * Runs the commands of agents the way Terminal would run them.
 *
 * An app that was opened in the Finder knows neither the `PATH` of Terminal nor the variables that
 * move the settings of an agent, so the login shell of the person is asked for them.
 *
 * @module terminal
 */
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Readable } from 'node:stream'

/** How long something that a program left running may keep its output open after its end. */
const LAST_OUTPUT_MS = 250

/** Stands before and after the answer, because the start files of a shell may print anything. */
const MARK = '--corelive-answer--'

/** How a program ended. Its text may quote settings with tokens, so nobody logs or shows it. */
type ProgramEnd =
  | { end: 'exit'; code: number | null; output: string; errors: string }
  | { end: 'timeout' }
  | { end: 'not-started' }

/** Where and for how long {@link runProgram} runs. */
interface RunOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  limitMs: number
}

/**
 * Runs one program with a list of arguments, never through a shell.
 *
 * {@link askLoginShell} and `agentConnections.ts` call it. After the time limit the program ends
 * together with everything that it started. It never rejects.
 *
 * @param file - The full path of the program.
 * @param args - Its arguments, each one passed on letter by letter.
 * @param options - Its folder, its variables and its time limit.
 * @returns How it ended, with what it printed.
 * @example
 * const result = await runProgram('/opt/homebrew/bin/codex', ['mcp', 'remove', 'corelive'], { cwd: home, env, limitMs: 30_000 })
 */
export async function runProgram(
  file: string,
  args: readonly string[],
  { cwd, env, limitMs }: RunOptions,
): Promise<ProgramEnd> {
  return new Promise((resolve) => {
    let child: ChildProcessByStdio<null, Readable, Readable>
    try {
      child = spawn(file, args, {
        cwd,
        env,
        // A process group of its own can be stopped as a whole.
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch {
      // Node throws at once for a file that is no program, and reports other reasons as an event.
      resolve({ end: 'not-started' })
      return
    }
    let output = ''
    let errors = ''
    child.stdout.setEncoding('utf8').on('data', (text) => (output += text))
    child.stderr.setEncoding('utf8').on('data', (text) => (errors += text))

    const finish = (result: ProgramEnd): void => {
      clearTimeout(limit)
      child.stdout.destroy()
      child.stderr.destroy()
      resolve(result)
    }
    const limit = setTimeout(() => {
      try {
        // An interactive shell ignores the polite signal.
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        // It ended in this very moment.
      }
      finish({ end: 'timeout' })
    }, limitMs)

    child.once('error', () => finish({ end: 'not-started' }))
    child.once('close', (code) => finish({ end: 'exit', code, output, errors }))
    child.once('exit', (code) =>
      setTimeout(
        () => finish({ end: 'exit', code, output, errors }),
        LAST_OUTPUT_MS,
      ),
    )
  })
}

/**
 * Asks the login shell for variables that a program in Terminal would get.
 *
 * The shell starts as in a new Terminal window, because many people set `PATH` in a file that only
 * an interactive shell reads. The question itself runs in `/bin/sh`, so it is the same for zsh,
 * bash and fish.
 *
 * @param shell - The full path of the person's login shell.
 * @param names - The variables. They become part of a command, so they are names from our code.
 * @param options - The folder, the variables and the time limit of the shell.
 * @returns The values, empty for a variable that is not set; null when the shell gave no answer.
 * @example
 * const answer = await askLoginShell('/bin/zsh', ['PATH'], { cwd: home, env: process.env, limitMs: 10_000 })
 */
export async function askLoginShell(
  shell: string,
  names: readonly string[],
  options: RunOptions,
): Promise<Record<string, string> | null> {
  const values = names.map((name) => `"$${name}"`).join(' ')
  const question = `/bin/sh -c 'printf "%s\\0" ${MARK} ${values} ${MARK}'`
  // csh and tcsh refuse "-l" beside another option, and read their start file anyway.
  const flags = shell.endsWith('csh') ? ['-i', '-c'] : ['-i', '-l', '-c']
  const result = await runProgram(shell, [...flags, question], options)
  if (result.end !== 'exit') return null
  const [, answer] = result.output.split(`${MARK}\0`)
  // No first mark, or no last one: the shell stopped before or during the answer.
  if (answer === undefined || result.output.split(MARK).length < 3) return null
  const texts = answer.split('\0')
  return Object.fromEntries(
    names.map((name, index) => [name, texts[index] ?? '']),
  )
}

/**
 * Finds a command in a list of folders, as a shell does.
 * @param command - The name of the command.
 * @param folders - The folders, the first one first.
 * @returns The full path; null when no folder has it.
 * @example await findCommand('codex', ['/opt/homebrew/bin']) // '/opt/homebrew/bin/codex'
 */
export async function findCommand(
  command: string,
  folders: readonly string[],
): Promise<string | null> {
  for (const folder of folders) {
    // A relative folder would mean another place for CoreLive than for Terminal.
    if (!isAbsolute(folder)) continue
    const file = join(folder, command)
    const isProgram = await access(file, constants.X_OK)
      .then(async () => (await stat(file)).isFile())
      .catch(() => false)
    if (isProgram) return file
  }
  return null
}

/**
 * Writes a command so that a person can paste it into zsh, bash or fish.
 * @param words - The command and its arguments.
 * @returns The line, with quotes only where they are needed.
 * @example toShellLine(['codex', 'mcp', 'add', "/a b"]) // "codex mcp add '/a b'"
 */
export function toShellLine(words: readonly string[]): string {
  return words
    .map((word) =>
      /^[\w@%+=:,./-]+$/.test(word)
        ? word
        : `'${word.replaceAll("'", `'\\''`)}'`,
    )
    .join(' ')
}
