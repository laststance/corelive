import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, onTestFinished, test } from 'vitest'

import { checkComments } from './check-comments.mjs'

/** Builds a small repository with these files. */
function repositoryWith(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'corelive-comments-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '--quiet'], { cwd: root })
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), text)
  }
  return root
}

test('a comment passes when it gives the reason and names files that exist', () => {
  // Arrange
  const root = repositoryWith({
    '.gitignore': '.env\ndist/\n',
    'apps/mac/src/sync.ts': [
      '// The Mac waits for the answer, see window.ts and apps/mac/src/window.ts.',
      '/* It reads ./window.ts, apps/mac/.env and apps/mac/dist, which a build writes. */',
      '// Next.js sends UTF-8. F5 loads the page again. The address is /app/gone.ts.',
      '// A page of the web: https://example.com/docs/gone.md',
      '// The line is #FFF000, and the app writes window-state.json.',
      '// SHA256 of UTF8 text, see https://www.w3.org/TR/WCAG21/ for the contrast.',
      '// Vitest runs every *.test.ts, and no .d.ts. All of apps/mac/src/window.{ts,test.ts} is here.',
      '// It begins at window.ts#L1-L2.',
      '// The names window.{ts,css} and gone.{ts,css} are patterns.',
      '// The settings are apps/mac/vitest.config.*, and the code stands in apps/mac/src/.',
      "// An import such as '../../src/window.ts' is written for another folder.",
    ].join('\n'),
    'apps/mac/src/window.ts': 'export const size = 1\n',
    'C++/notes.md': 'The window is in ../apps/mac/src/window.ts.\n',
    'scripts/build.mjs': 'export const builds = true\n',
    'USAGE.md':
      'Run `node $CLAUDE_PROJECT_DIR/scripts/build.mjs`, then `$HOME/scripts/gone.mjs`.\n',
    'README.md':
      'Start with [the window](apps/mac/src/window.ts) or [README.md](README.md).\n',
  })
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual([])
})

test.each([
  {
    kind: 'a comment in TypeScript',
    file: 'apps/mac/src/sync.ts',
    text: 'const a = 1\n// The types stand in types/ipc.ts.\n',
    fault: 'apps/mac/src/sync.ts:2: the repository has no “types/ipc.ts”.',
  },
  {
    kind: 'a comment between the parts of a page',
    file: 'apps/mac/src/Page.tsx',
    text: 'const page = <p>Don’t `stop` // here{/* see Gone.tsx */}</p>\n',
    fault: 'apps/mac/src/Page.tsx:1: the repository has no “Gone.tsx”.',
  },
  {
    kind: 'a comment in a file whose name has an umlaut',
    file: 'apps/mac/src/über.ts',
    text: '// See gone.ts.\n',
    fault: 'apps/mac/src/über.ts:1: the repository has no “gone.ts”.',
  },
  {
    kind: 'a name with a letter in the wrong case',
    file: 'apps/mac/src/sync.ts',
    text: '// See apps/mac/src/Window.ts.\n',
    fault:
      'apps/mac/src/sync.ts:1: the repository has no “apps/mac/src/Window.ts”.',
  },
  {
    kind: 'a folder in a document',
    file: 'README.md',
    text: '# Start\n\nThe pictures stand in `apps/mac/pictures`.\n',
    fault: 'README.md:3: the repository has no “apps/mac/pictures”.',
  },
  {
    kind: 'a folder with a slash behind its name',
    file: 'README.md',
    text: 'The pictures stand in apps/mac/pictures/.\n',
    fault: 'README.md:1: the repository has no “apps/mac/pictures”.',
  },
  {
    kind: 'a name in bold',
    file: 'README.md',
    text: 'Read **gone.md** first.\n',
    fault: 'README.md:1: the repository has no “gone.md”.',
  },
  {
    kind: 'a comment in a stylesheet',
    file: 'apps/mac/src/page.css',
    text: 'a { color: red } /* as in gone.css */\n',
    fault: 'apps/mac/src/page.css:1: the repository has no “gone.css”.',
  },
  {
    kind: 'the second of two names with a comma between them',
    file: 'README.md',
    text: 'Read README.md,gone.md first.\n',
    fault: 'README.md:1: the repository has no “gone.md”.',
  },
  {
    kind: 'a name that begins with a dot',
    file: 'README.md',
    text: 'The rules stand in .gone.js.\n',
    fault: 'README.md:1: the repository has no “.gone.js”.',
  },
  {
    kind: 'a path behind the variable for the folder of the repository',
    file: 'README.md',
    text: 'Run `node $CLAUDE_PROJECT_DIR/src/window.ts`.\n',
    fault: 'README.md:1: the repository has no “src/window.ts”.',
  },
  {
    kind: 'a link out of the repository',
    file: 'README.md',
    text: 'See [the plan](../plan.md).\n',
    fault: 'README.md:1: the repository has no “../plan.md”.',
  },
  {
    kind: 'a link to a file that stands in another folder',
    file: 'README.md',
    text: 'See [the window](window.ts).\n',
    fault: 'README.md:1: the repository has no “window.ts”.',
  },
  {
    kind: 'a name with the ending of a module',
    file: 'apps/mac/src/sync.ts',
    text: '// See gone.mts.\n',
    fault: 'apps/mac/src/sync.ts:1: the repository has no “gone.mts”.',
  },
  {
    kind: 'a link in a document that is right only from another folder',
    file: 'apps/mac/README.md',
    text: 'See [the window](./window.ts).\n',
    fault: 'apps/mac/README.md:1: the repository has no “./window.ts”.',
  },
  {
    kind: 'a comment in a workflow behind a word with an apostrophe',
    file: '.github/workflows/test.yml',
    text: "name: Don't wait # gone.mjs isn't ready\n",
    fault: '.github/workflows/test.yml:1: the repository has no “gone.mjs”.',
  },
  {
    kind: 'a comment in a workflow',
    file: '.github/workflows/test.yml',
    text: 'name: Test # runs scripts/gone.mjs\n',
    fault:
      '.github/workflows/test.yml:1: the repository has no “scripts/gone.mjs”.',
  },
])('$kind fails when it names a missing file', ({ file, text, fault }) => {
  // Arrange
  const root = repositoryWith({
    'apps/mac/src/window.ts': 'export const size = 1\n',
    [file]: text,
  })
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual([fault])
})

test.each([
  ['// The Mac sends nothing before it has an account (D4).', 'D4'],
  ['/** Counts the lines, archive included (#216 EA11b). */', 'EA11b'],
  ['// Regression: ISSUE-003, the note was empty.', 'ISSUE-003'],
  ['// The button starts once (codex #6).', 'codex #6'],
  ['// The colors follow §6e of the design.', '§6e'],
  ['// An account that is out stays out (D7.3).', 'D7.3'],
  [
    '// Report: .gstack/qa-reports/run-1/report.md',
    '.gstack/qa-reports/run-1/report.md',
  ],
])('a comment fails with a label of a plan: %s', (comment, label) => {
  // Arrange
  const root = repositoryWith({
    '.gitignore': '.gstack/\n',
    'sync.ts': `${comment}\n`,
  })
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual([
    `sync.ts:1: nobody can look up “${label}”. Write the reason itself. A name that everybody knows goes into KNOWN_NAMES.`,
  ])
})

test('a document at the root names the whole path, and a comment inside a package may leave out its start', () => {
  // Arrange
  const root = repositoryWith({
    'apps/mac/scripts/dev.mjs': '// Started by scripts/dev.mjs.\n',
    'README.md': 'Run `scripts/dev.mjs`.\n',
    'scripts/build.mjs': 'export const builds = true\n',
  })
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual([
    'README.md:1: the repository has no “scripts/dev.mjs”.',
  ])
})

test('a file that only this machine ignores is missing for everybody else', () => {
  // Arrange
  const root = repositoryWith({
    '.git/info/exclude': 'gone.ts\n',
    'sync.ts': '// The names stand in gone.ts.\n',
  })
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual(['sync.ts:1: the repository has no “gone.ts”.'])
})

test('a file that was deleted and not yet staged is missing', () => {
  // Arrange
  const root = repositoryWith({
    'names.ts': 'export const first = 1\n',
    'sync.ts': '// The names stand in names.ts.\n',
  })
  execFileSync('git', ['add', '.'], { cwd: root })
  rmSync(path.join(root, 'names.ts'))
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual(['sync.ts:1: the repository has no “names.ts”.'])
})

test('a link to a folder is not read, because what it leads to can stand outside the repository', () => {
  // Arrange
  const root = repositoryWith({ 'sync.ts': '// The Mac waits.\n' })
  symlinkSync(tmpdir(), path.join(root, 'linked'))
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual([])
})

test('a label or a file name in a string is no comment', () => {
  // Arrange
  const root = repositoryWith({
    'page.css': 'a::after { content: "/* gone.ts */" }\n',
    'settings.jsonc':
      '{ "every": "src/*.ts", "one": "gone.ts", "all": "**/*.js" }\n',
    'start.sql': "SELECT '-- gone.ts';\n",
    'test.yml': 'message: "a text # D4"\n',
    'sync.ts': [
      "const name = 'D4 // gone.ts'",
      'const text = `EA3 /* gone.ts */ ${name} // D4`',
      'const pattern = /\\/\\/ D4 gone.ts/',
    ].join('\n'),
  })
  // Act
  const faults = checkComments(root, [])
  // Assert
  expect(faults).toEqual([])
})

test('a file on the list may hold a label, and has to leave the list when it is clean or gone', () => {
  // Arrange
  const root = repositoryWith({
    'clean.ts': '// The Mac waits for the answer.\n',
    'waiting.ts': '// The Mac waits for the answer (D4).\n',
  })
  // Act
  const faults = checkComments(root, ['clean.ts', 'gone.ts', 'waiting.ts'])
  // Assert
  expect(faults).toEqual([
    'clean.ts: it is clean or gone. Take it out of STILL_TO_REPAIR.',
    'gone.ts: it is clean or gone. Take it out of STILL_TO_REPAIR.',
  ])
})
