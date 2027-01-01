#!/usr/bin/env node
/**
 * Fails when a comment or a document points at something that a reader cannot find.
 *
 * That is a file which the repository does not have, or a label of a plan or a review: capital letters
 * with a number. Plans are deleted when they are done, so a comment gives the reason itself. Names are
 * compared with Git, not with the disk. They have to be right in a fresh checkout, with every letter in
 * its case.
 *
 * It does not check whether a comment is true, nor the names in strings and in the titles of tests.
 *
 * `pnpm check:comments` starts it. `pnpm validate` and the Lint workflow run it for every change.
 *
 * @module check-comments
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from '@typescript/typescript6'

/**
 * Files that still hold a label or a wrong name, because other work changes them at the moment.
 * A file that is clean has to leave this list, so the list only gets shorter.
 */
const STILL_TO_REPAIR = [
  'apps/desktop/electron/MenuManager.ts',
  'apps/desktop/electron/WindowManager.ts',
  'apps/desktop/electron/ipc/ipc-schemas.ts',
  'apps/desktop/electron/main.ts',
  'apps/desktop/electron/offline/OfflineEditorController.test.ts',
  'apps/desktop/electron/offline/SignInCoordinator.ts',
  'apps/desktop/electron/offline/WorkspaceService.test.ts',
  'apps/desktop/electron/offline/WorkspaceService.ts',
  'apps/desktop/electron/offline/categoryConvergence.test.ts',
  'apps/desktop/electron/offline/categoryMerge.ts',
  'apps/desktop/electron/offline/categoryReceipts.ts',
  'apps/desktop/electron/offline/categoryState.ts',
  'apps/desktop/electron/offline/categorySync.test.ts',
  'apps/desktop/electron/offline/categorySyncTestkit.ts',
  'apps/desktop/electron/offline/workspace-worker.ts',
  'apps/desktop/electron/preload-settings.ts',
  'apps/desktop/renderer/NativeEditor.regression-1.test.tsx',
  'apps/desktop/renderer/editor/CategoryManagementPanel.tsx',
  'apps/desktop/renderer/editor/DurableEditorStore.ts',
  'apps/desktop/renderer/editor/SharedCategoryPicker.tsx',
  'apps/desktop/renderer/editor/SharedEditorSurface.tsx',
  'apps/desktop/renderer/editor/TodayEmber.tsx',
  'apps/desktop/renderer/editor/categoryCopy.ts',
  'apps/desktop/renderer/settings/AppUpdateSettings.tsx',
  'apps/desktop/renderer/settings/ElectronSettingsPage.tsx',
  'apps/desktop/renderer/settings/OfflineCategoryManagement.tsx',
  'apps/desktop/renderer/settings/SettingsProvider.test.tsx',
  'apps/desktop/renderer/settings/SettingsProvider.tsx',
  'apps/desktop/renderer/settings/SettingsSection.tsx',
  'apps/desktop/renderer/settings/account/AccountSection.test.tsx',
  'apps/desktop/renderer/settings/account/AccountSection.tsx',
  'apps/desktop/renderer/settings/account/MiddleTruncate.tsx',
  'apps/desktop/renderer/settings/account/SyncDetailRowItem.tsx',
  'apps/desktop/renderer/settings/account/SyncDetailsPage.test.tsx',
  'apps/desktop/renderer/settings/account/SyncDetailsPage.tsx',
  'apps/desktop/renderer/settings/account/accountCopy.ts',
  'apps/desktop/renderer/settings/hooks/useShortcutCapture.ts',
  'apps/desktop/renderer/settings/settingsTestkit.tsx',
  'apps/desktop/renderer/settings/useThemePersistence.ts',
  'apps/desktop/scripts/qa-fixture-states.ts',
  'apps/desktop/scripts/qa-fixtures.test.ts',
  'apps/desktop/scripts/qa-settings.ts',
  'apps/web/src/components/login-shell/LoginShell.tsx',
  'packages/desktop-contract/src/constants.ts',
  'packages/desktop-contract/src/offline-editor-api.ts',
  'packages/desktop-contract/src/offline-workspace-v2.ts',
  'packages/live-editor/src/activity-card.ts',
  'packages/live-editor/src/calcMonthlyMaxDates.ts',
  'packages/live-editor/src/heatmap-intensity.ts',
  'packages/live-editor/src/styles/base.css',
  'packages/live-editor/src/themes/preview.ts',
  'packages/live-editor/src/themes/registry.ts',
]

/** What looks like a label or like a file of this repository. Everybody knows these names, or can look them up. */
const KNOWN_NAMES = [
  /\bhttps?:\/\/[^\s)>\]]+/g,
  // The lines of a file, as GitHub writes them.
  /#L\d+(?:-L\d+)?\b/g,
  /\b(?:Next|Node)\.js\b/gi,
  /\b(?:UTF|SHA)-?\d+\b/g,
  /\b(?:A11y|I18n)\b/gi,
  /\bUTC[+-]\d+\b/g,
  /\bYYYY-\d+\b/g,
  /\bARM64\b/g,
  /\bV8\b/g,
  /\bMP3\b/g,
  // Headings, the keys of a keyboard, the chip of a Mac and a color space.
  /\bH[1-6]\b/g,
  /\bF(?:[1-9]|1\d|2[0-4])\b/g,
  /\bApple M\d\b/g,
  /\bDisplay P3\b/g,
  // electron-builder writes it for the updates of the Mac app.
  /\blatest-mac\.yml\b/g,
]

/** The ways in which comments pointed at plans and reviews. */
const LABELS = [
  // Capital letters with a number, and sometimes more behind it. A color starts with #.
  /(?<![%#])\b[A-Z]+[-#]?\d{1,3}(?:\.\d+)*[a-z]?\b/g,
  /§\s?[\w.]*/g,
  /\b(?:codex|claude|decision|finding|review) #\d+/gi,
  // The first name of the command that ships. Its steps had numbers too.
  /(?<![\w/])\/ship\b(?: Step \d+)?/g,
  // Reports of a test stand on one machine only.
  /\.gstack\/qa-reports\/\S+\.\w+/g,
]

// A folder can stand in brackets, as in the routes of Next.js.
const SEGMENT = String.raw`(?:\([\w-]+\)|\[+[\w.-]+\]+|[\w.@-]+)`
// A path that starts with a slash, a tilde or an address belongs to the Mac or to the web.
// One star in front makes a pattern such as *.test.ts, and two make a word bold.
// Claude Code puts the folder of the repository into a variable. What stands behind any other one is elsewhere.
const PROJECT = String.raw`\$\{?CLAUDE_PROJECT_DIR\}?\/`
const START = String.raw`(?:(?<=${PROJECT})|(?<![\w/~:.@{$-]|(?<!\*)\*))`
const BEHIND_PROJECT = new RegExp(`${PROJECT}$`)
// A name alone counts for source files only: a JSON file or a picture is often one that the app writes.
const SOURCE_FILE = new RegExp(
  String.raw`${START}(?:${SEGMENT}\/)*[\w.@-]*\w\.(?:[jt]sx?|[cm][jt]s|css|sql|md|ya?ml|sh|html|[ch])(?![\w/-]|\.\w)`,
  'g',
)

/** Keeps the lines and columns of a text, and blanks everything that is no match. */
function keepOnly(text, pattern) {
  let kept = ''
  let end = 0
  for (const match of text.matchAll(pattern)) {
    kept += blank(text.slice(end, match.index)) + match[0]
    end = match.index + match[0].length
  }
  return kept + blank(text.slice(end))
}

const blank = (text) => text.replace(/[^\n]/g, ' ')

/** Keeps the comments of a file without a parser. What looks like one inside quotes is text. */
function keepComments(text, comment) {
  // An apostrophe inside a word opens nothing.
  const quoted = /(?<![\w)])(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/
  // The first place wins, so a comment with an apostrophe is a comment, and a string with // is a string.
  const either = new RegExp(`${quoted.source}|(${comment.source})`, 'gm')
  return keepOnly(
    text.replace(either, (match, kept) => (kept ? match : blank(match))),
    new RegExp(comment.source, 'gm'),
  )
}

const LITERALS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
  ts.SyntaxKind.RegularExpressionLiteral,
  ts.SyntaxKind.JsxText,
])

/** Blanks strings, patterns and the text of a page, where `//` starts no comment. */
function withoutLiterals(file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    /\.[cm]?ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.TSX,
  )
  let end = 0
  let code = ''
  const visit = (node) => {
    if (LITERALS.has(node.kind)) {
      // The text of a page begins right behind the tag before it.
      const start =
        node.kind === ts.SyntaxKind.JsxText ? node.pos : node.getStart(source)
      code += text.slice(end, start) + blank(text.slice(start, node.end))
      end = node.end
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return code + text.slice(end)
}

/**
 * Blanks everything in a file that is no comment. A Markdown file is a comment as a whole.
 * @returns The comments at their places, or null for a kind of file that has none.
 */
function commentsOf(file, text) {
  if (file.endsWith('.md')) return text
  if (/\.[cm]?[jt]sx?$/.test(file))
    return keepOnly(withoutLiterals(file, text), /\/\*[\s\S]*?\*\/|\/\/.*/g)
  if (file.endsWith('.css')) return keepComments(text, /\/\*[\s\S]*?\*\//)
  if (/\.(?:c|h|jsonc)$/.test(file))
    return keepComments(text, /\/\*[\s\S]*?\*\/|\/\/.*/)
  if (file.endsWith('.html')) return keepOnly(text, /<!--[\s\S]*?-->/g)
  if (file.endsWith('.sql')) return keepComments(text, /--.*|\/\*[\s\S]*?\*\//)
  if (
    /\.(?:ya?ml|sh|example)$|(?:^|\/)\.\w*ignore$|^\.husky\/|^\.worktreeinclude$/.test(
      file,
    ) &&
    file !== 'pnpm-lock.yaml'
  )
    return keepComments(text, /(?<=^|\s)#.*/)
  return null
}

/** Collects each way to name a file or a folder from one of the folders above it. */
function namesOf(files) {
  const names = new Set()
  for (const file of files) {
    const parts = file.split('/')
    for (let start = 0; start < parts.length; start += 1)
      for (let end = start + 1; end <= parts.length; end += 1)
        names.add(parts.slice(start, end).join('/'))
  }
  return names
}

/**
 * Tells which of these paths the repository ignores: settings of each machine and what a build writes.
 * @throws When Git cannot answer, because its silence would look like "not ignored".
 */
function ignoredByRepository(root, paths) {
  const { status, stdout, stderr } = spawnSync(
    'git',
    // The disk of a Mac takes DIST for dist, and the one of CI does not.
    [
      '-c',
      'core.ignoreCase=false',
      'check-ignore',
      '--no-index',
      '--verbose',
      '-z',
      '--stdin',
    ],
    // Git knows a missing folder as a folder only by the slash at its end.
    {
      cwd: root,
      encoding: 'utf8',
      input: paths.flatMap((name) => [name, `${name}/`]).join('\0'),
    },
  )
  if (status !== 0 && status !== 1) throw new Error(stderr)
  const ignored = new Set()
  const answers = stdout.split('\0')
  for (let at = 0; at + 3 < answers.length; at += 4) {
    const [source, , pattern, name] = answers.slice(at, at + 4)
    // The machine has ignore files too, and nobody else has them. A pattern with ! takes a file back.
    if (/^(?!\/)(?:.*\/)?\.gitignore$/.test(source) && !pattern.startsWith('!'))
      ignored.add(name.replace(/\/$/, ''))
  }
  return ignored
}

/**
 * Reads every comment and document of a repository.
 *
 * The command below and its test call it.
 *
 * @param {string} root - The root folder, with a Git repository in it.
 * @param {readonly string[]} stillToRepair - Files that may hold a fault, and must hold one.
 * @returns {string[]} One line for each fault, with its place.
 * @throws When Git cannot list the files.
 * @example checkComments('/repo', []) // => ['<file>:<line>: …']
 */
export function checkComments(root, stillToRepair) {
  const files = execFileSync(
    'git',
    // Without -z, Git writes a name with an umlaut in quotes, and nobody could open it.
    // A new file counts before `git add`, so that the check can run before a commit.
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\0')
    // Git still lists a file that was deleted and not yet staged, and a link may lead out of the repository.
    .filter(
      (file) =>
        file &&
        lstatSync(path.join(root, file), { throwIfNoEntry: false })?.isFile(),
    )
  const names = namesOf(files)
  const fromRoot = new Set(
    files.flatMap((file) =>
      file.split('/').map((_, end, parts) => parts.slice(0, end + 1).join('/')),
    ),
  )
  const folders = new Set(
    files
      .filter((file) => file.includes('/'))
      .map((file) => file.split('/')[0]),
  )
  // What begins with a folder of the root is a path, so a folder in it has to exist too.
  const pathFromRoot = new RegExp(
    String.raw`${START}(?:${[...folders].map((folder) => RegExp.escape(folder)).join('|')})(?:\/${SEGMENT})+\/?(?![\w*{[(<…/-]|\.[\w*{])`,
    'g',
  )

  const faults = []
  for (const file of files) {
    const comments = commentsOf(
      file,
      readFileSync(path.join(root, file), 'utf8'),
    )
    if (comments === null) continue
    const plain = KNOWN_NAMES.reduce(
      (rest, name) => rest.replace(name, blank),
      // `{ts,css}` stands for several files, so it makes a pattern of the name.
      comments.replace(/\{[^{}\s]*,[^{}\s]*\}/g, (group) =>
        '*'.repeat(group.length),
      ),
    )
    plain.split('\n').forEach((line, index) => {
      const at = `${file}:${index + 1}`
      for (const pattern of LABELS)
        for (const [label] of line.matchAll(pattern))
          faults.push({
            file,
            text: `${at}: nobody can look up “${label}”. Write the reason itself. A name that everybody knows goes into KNOWN_NAMES.`,
          })
      const written = new Map()
      for (const pattern of [SOURCE_FILE, pathFromRoot])
        for (const { 0: name, index: start } of line.matchAll(pattern))
          written.set(name.replace(/[./]+$/, ''), line.slice(0, start))
      for (const [name, before] of written) {
        // `.d.ts` and `.test.ts` are endings, and a package has its own files.
        if (/^\.(?:d|test)\.\w+$|(?:^|\/)node_modules\//.test(name)) continue
        // A link starts at its document. An example in a comment can be written for another folder.
        const isLink = file.endsWith('.md') && before.endsWith('](')
        const wanted = isLink
          ? path.posix.join(path.posix.dirname(file), name)
          : name.replace(/^(?:\.{1,2}\/)+/, '').replace(/^@\//, 'src/')
        // A document at the root speaks about the whole repository, a comment about its own package.
        const isWhole =
          isLink ||
          BEHIND_PROJECT.test(before) ||
          (!file.includes('/') && folders.has(wanted.split('/')[0]))
        if (!(isWhole ? fromRoot : names).has(wanted))
          faults.push({
            file,
            wanted,
            text: `${at}: the repository has no “${name}”.`,
          })
      }
    })
  }

  const ignored = ignoredByRepository(
    root,
    // Git refuses to speak about a path outside of the repository.
    faults.flatMap(({ wanted }) =>
      wanted?.startsWith('..') ? [] : (wanted ?? []),
    ),
  )
  const real = faults.filter(({ wanted }) => !wanted || !ignored.has(wanted))
  return [
    ...real
      .filter(({ file }) => !stillToRepair.includes(file))
      .map(({ text }) => text),
    ...stillToRepair
      .filter((file) => !real.some((fault) => fault.file === file))
      .map(
        (file) =>
          `${file}: it is clean or gone. Take it out of STILL_TO_REPAIR.`,
      ),
  ]
}

// An old Node.js does not know `main`. Then the check runs, because its silence would look like a pass.
if (import.meta.main ?? true) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const faults = checkComments(root, STILL_TO_REPAIR)
  if (faults.length > 0) {
    console.error(faults.join('\n'))
    console.error(`\n${faults.length} faults in comments and documents.`)
    process.exitCode = 1
  }
}
