/**
 * Fails when the help on the website and the app differ.
 *
 * It reads the menus, the agent tools, the keys and the controls of every window from the code, and
 * compares them with the help in `apps/web/src/app/(site)/help/_content`, in both directions. A new
 * setting, menu item, button or tool without help is an error, and so is help for one that is gone.
 *
 * It does not compare what the help says about a name: neither the first value of a setting, nor the
 * section it stands in, nor whether an explanation is right.
 *
 * `pnpm check:help` starts it. `pnpm validate` and the Lint workflow run it for every change.
 *
 * @module check-help
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { HELP_ARTICLES } from '@corelive/desktop-contract/constants'
import ts from '@typescript/typescript6'

import {
  AGENT_TOOL_LIST,
  ARTICLES,
  helpAddresses,
  textsOf,
} from '../../web/src/app/(site)/help/_content'
import { REFERENCE_PAGES } from '../../web/src/app/(site)/help/_content/reference'
import { AGENT_TOOLS } from '../../web/src/app/(site)/help/_content/reference/agentTools'
import { DASHBOARD } from '../../web/src/app/(site)/help/_content/reference/dashboard'
import {
  KEY_GROUPS,
  OWN_KEYS,
} from '../../web/src/app/(site)/help/_content/reference/keys'
import { LIVE_EDITOR } from '../../web/src/app/(site)/help/_content/reference/liveEditor'
import { MAC_SETTINGS } from '../../web/src/app/(site)/help/_content/reference/macSettings'
import { MENUS } from '../../web/src/app/(site)/help/_content/reference/menus'
import { SETTINGS_HINT } from '../../web/src/app/(site)/help/_content/settingsHint'
import type { ReferencePage } from '../../web/src/app/(site)/help/_content/types'

import {
  checkArticles,
  checkPictures,
  checkWords,
  compareMenus,
  compareTools,
  compareWindow,
  macKeys,
  type Problem,
} from './help/compareHelp'
import { readKeys } from './help/readKeys'
import { findUnreadMenus, readMenuLabels, readMenus } from './help/readMenus'
import { readTexts } from './help/readTexts'
import { WindowReader } from './help/readWindow'
import { PICTURE_SCENES } from './help/scenes'

/** The page that lists the controls of each window document of the Mac app. */
const PAGE_OF_DOCUMENT: Readonly<Record<string, ReferencePage>> = {
  'index.html': LIVE_EDITOR,
  'settings.html': MAC_SETTINGS,
}

/** Where the windows and pages of {@link checkHelp} have their controls. Each one has to belong to one of them. */
const FOLDERS_WITH_CONTROLS = [
  'apps/desktop/renderer',
  'apps/web/src/app/(account)/(main)',
  'apps/web/src/components',
  'packages/live-editor/src',
]

/** Files with controls that no page of the help lists, each with the reason. */
const OUTSIDE_THE_HELP: readonly { path: RegExp; because: string }[] = [
  {
    path: /^apps\/web\/src\/components\/(auth|login-shell)\//,
    because: 'Signing in is no part of a window that the help lists.',
  },
  {
    path: /^apps\/web\/src\/components\/WrongAddress\.tsx/,
    because: 'It is the answer to an address that no page has.',
  },
]

/** What a dialog of macOS says when there is nothing to decide. */
const PLAIN_ANSWERS = ['OK', 'Cancel', 'Close']

/** The keys of a keyboard as the help writes them. */
const KEY_SIGNS: Readonly<Record<string, string>> = {
  ' ': 'Space',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  Backspace: 'delete',
  Delete: 'delete',
  Escape: 'esc',
  PageDown: 'pagedown',
  PageUp: 'pageup',
}

/** What one part of the app has, for the summary. */
interface Count {
  part: string
  count: number
}

/** The result of {@link checkHelp}. */
interface HelpReport {
  counts: Count[]
  problems: Problem[]
}

/** Finds the window documents of the Mac app and the script that each one starts. */
function readDocuments(
  repository: string,
): { document: string; script: string }[] {
  const folder = join(repository, 'apps/desktop/renderer')
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.html'))
    .map((document) => {
      const source = /<script[^>]+src="([^"]+)"/.exec(
        readFileSync(join(folder, document), 'utf8'),
      )?.[1]
      if (!source) throw new Error(`${document} starts no script.`)
      return {
        document,
        script: relative(repository, join(folder, source.replace(/^\//, ''))),
      }
    })
}

/** Finds the pages of the Dashboard, with everything that Next.js draws around or instead of them. */
function readDashboardPages(repository: string): string[] {
  const folder = join(repository, 'apps/web/src/app/(account)/(main)')
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) =>
      /(^|\/)(page|layout|template|error|loading|not-found|default)\.tsx$/.test(
        file,
      ),
    )
    .map((file) => relative(repository, join(folder, file)))
    .concat('apps/web/src/app/error.tsx')
}

/**
 * Compares the app in a repository with the help.
 * @param repository - The root folder.
 * @returns How much there is of each part, and every difference.
 * @throws When a part of the app cannot be read at all.
 * @example const { problems } = await checkHelp('/repo')
 */
async function checkHelp(repository: string): Promise<HelpReport> {
  const problems: Problem[] = []
  const counts: Count[] = []
  const reader = new WindowReader(repository)
  const answers = await readAnswers(repository, reader)
  const names = new Set<string>([
    ...REFERENCE_PAGES.flatMap(namesInPage),
    ...answers.map(({ name }) => name),
  ])
  const windows = [
    ...readDocuments(repository).map(({ document, script }) => ({
      page: PAGE_OF_DOCUMENT[document],
      roots: [script],
      name: document,
    })),
    {
      page: DASHBOARD,
      roots: readDashboardPages(repository),
      name: 'CoreLive Dashboard',
    },
  ]
  for (const { page, roots, name } of windows) {
    const { controls, unknownParts } = await reader.read(roots)
    problems.push(
      ...unknownParts.map((part) => ({
        text: `This script does not know whether ${part} is a control. Add it to PART_KINDS in readWindow.ts.`,
      })),
    )
    if (page) {
      problems.push(...compareWindow(page, controls))
      counts.push({
        part: page.title,
        count: page.groups.reduce(
          (sum, group) => sum + group.entries.length,
          0,
        ),
      })
    } else if (controls.length > 0)
      problems.push({
        text: `${name} has controls, and no page of the help lists them.`,
        at: controls[0]!.at,
      })
  }

  problems.push(
    ...reader
      .findUnreached(FOLDERS_WITH_CONTROLS)
      .filter((at) => !OUTSIDE_THE_HELP.some(({ path }) => path.test(at)))
      .map((at) => ({
        text: 'This control belongs to no window that this script reads.',
        at,
      })),
  )

  const { menuBar, menuBarIcon, tools, firstKeys } = await readMenus()
  const items = [
    ...menuBar,
    // The small menu for emergencies has the same names as the full one.
    ...menuBarIcon.filter(
      ({ name }, index) =>
        menuBarIcon.findIndex((item) => item.name === name) === index,
    ),
  ]
  problems.push(
    ...findUnreadMenus(join(repository, 'apps/desktop/electron')).map(
      (file) => ({
        text: `${file} builds a menu that this script does not read. Add it to readMenus.ts.`,
      }),
    ),
    ...compareMenus(MENUS, items),
    ...readMenuLabels(join(repository, 'apps/desktop/electron'))
      .filter((label) => !namesInPage(MENUS).includes(label))
      .map((label) => ({
        text: `menus: the help does not have “${label}”, which stands in the source of a menu.`,
      })),
    ...compareTools(AGENT_TOOLS, tools),
    ...compareKeys({ ...firstKeys, chrome: readChromeKey(repository) }),
    ...compareHandledKeys(readKeys(repository)),
    ...compareAnswers(answers),
  )
  counts.push(
    { part: MENUS.title, count: items.length },
    { part: 'Tools for AI agents', count: tools.size },
  )

  const allAddresses = helpAddresses()
  const addresses = new Set(allAddresses)
  problems.push(
    ...allAddresses
      .filter((address, index) => allAddresses.indexOf(address) !== index)
      .map((address) => ({ text: `Two rows have the address ${address}.` })),
    ...checkArticles(ARTICLES, addresses),
    ...HELP_ARTICLES.filter((slug) => !addresses.has(`/help/${slug}`)).map(
      (slug) => ({
        text: `Settings leads to the article ${slug}, which does not exist.`,
      }),
    ),
    ...checkPictures(
      ARTICLES,
      REFERENCE_PAGES,
      (picture) => new Map(Object.entries(PICTURE_SCENES)).get(picture)?.marks,
    ),
    ...checkWords(textsOfTheHelp(), {
      names,
      keys: new Set([
        ...KEY_GROUPS.flatMap(({ entries }) =>
          entries.flatMap((entry) => entry.keys),
        ),
        // One of these alone is a part of a key or moves the focus, in every app.
        '⌃',
        '⌥',
        '⇧',
        '⌘',
        'tab',
      ]),
      texts: readTexts(repository),
      addresses,
    }),
  )
  return { counts, problems }
}

/** Reads the key that Chrome offers for the extension. */
function readChromeKey(repository: string): string {
  const { commands } = JSON.parse(
    readFileSync(
      join(repository, 'apps/desktop/chrome-extension/manifest.json'),
      'utf8',
    ),
  ) as {
    commands: { _execute_action: { suggested_key: { default: string } } }
  }
  return commands._execute_action.suggested_key.default
}

/** Compares the keys that no menu shows with the help. */
function compareKeys(keys: Record<keyof typeof OWN_KEYS, string>): Problem[] {
  return Object.entries(OWN_KEYS).flatMap(([action, written]) => {
    const real = macKeys(keys[action as keyof typeof OWN_KEYS])
    // The help puts a space before a word, as in "⌥ Space".
    return written.replace(' ', '') === real
      ? []
      : [
          {
            text: `keys: ${action} has ${real || 'no key'}, and the help says ${written}.`,
          },
        ]
  })
}

/**
 * Compares the keys that the windows listen for with the page of all keys.
 *
 * A group with `listenedIn` belongs to the files of that folder, so the same key in another window
 * does not answer for it.
 */
function compareHandledKeys(keys: ReadonlyMap<string, string[]>): Problem[] {
  const handled = [...keys].flatMap(([key, files]) => {
    const isWithCommand = key.length > 1 && key.startsWith('⌘')
    const plain = isWithCommand ? key.slice(1) : key
    const sign = `${isWithCommand ? '⌘' : ''}${KEY_SIGNS[plain] ?? plain}`
    return files.map((file) => ({ sign, file }))
  })
  // The help puts a space before a word, as in "⌘ Enter".
  const groups = KEY_GROUPS.flatMap(({ title, entries, listenedIn }) =>
    listenedIn === undefined
      ? []
      : [
          {
            title,
            listenedIn,
            keys: entries.flatMap((entry) =>
              entry.keys.map((key) => key.replace(' ', '')),
            ),
          },
        ],
  )
  const missing = handled.flatMap(({ sign, file }) =>
    groups.some(
      (group) => file.startsWith(group.listenedIn) && group.keys.includes(sign),
    )
      ? []
      : [
          {
            text: `keys: the help does not have ${sign}, which a window listens for.`,
            at: file,
          },
        ],
  )
  // The keys of all other groups come from the menus, the settings and Chrome.
  const gone = groups.flatMap((group) =>
    group.keys
      .filter(
        (key) =>
          !handled.some(
            ({ sign, file }) =>
              sign === key && file.startsWith(group.listenedIn),
          ),
      )
      .map((key) => ({
        text: `keys: no window listens for ${key} any more. It is in the group “${group.title}”.`,
      })),
  )
  return [...missing, ...gone]
}

/** A button outside the listed windows. */
interface Answer {
  name: string
  at: string
}

/** Reads the buttons of the dialogs in one file. An old name in a comment is no button.
 * @example buttonsIn("showMessageBox({ buttons: ['Later'] })") // => ['Later']
 */
function buttonsIn(source: string): string[] {
  const names: string[] = []
  const visit = (node: ts.Node, isInList: boolean): void => {
    if (isInList && ts.isStringLiteralLike(node)) names.push(node.text)
    const isList =
      ts.isPropertyAssignment(node) && node.name.getText() === 'buttons'
    ts.forEachChild(node, (child) => visit(child, isInList || isList))
  }
  visit(
    ts.createSourceFile('dialog.ts', source, ts.ScriptTarget.Latest, true),
    false,
  )
  return names
}

/**
 * Reads the buttons outside the listed windows: those of the dialogs that macOS draws, of the window
 * for signing in, and of the Chrome extension.
 */
async function readAnswers(
  repository: string,
  reader: WindowReader,
): Promise<Answer[]> {
  const electron = join(repository, 'apps/desktop/electron')
  const answers: Answer[] = []
  for (const file of readdirSync(electron, {
    recursive: true,
    encoding: 'utf8',
  }))
    if (/\.ts$/.test(file) && !/\.test\.|__tests__/.test(file))
      for (const name of buttonsIn(readFileSync(join(electron, file), 'utf8')))
        answers.push({ name, at: `apps/desktop/electron/${file}` })

  const extension = 'apps/desktop/chrome-extension/popup.html'
  for (const [, , content = ''] of readFileSync(
    join(repository, extension),
    'utf8',
  ).matchAll(/<(label|button)\b[^>]*>([\s\S]*?)<\/\1>/g))
    // The name as the screen has it: without tags, and without the line breaks of the file.
    answers.push({
      name: content
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
      at: extension,
    })

  const signIn = 'apps/web/src/app/(account)/login-shell/page.tsx'
  for (const { names, at } of (await reader.read([signIn])).controls)
    answers.push(...names.map((name) => ({ name, at })))
  return answers.filter(
    ({ name }, index) =>
      !/^\w+ing\b.*…$/.test(name) &&
      answers.findIndex((answer) => answer.name === name) === index,
  )
}

/** Finds buttons outside the listed windows that no text and no list of the help explains. */
function compareAnswers(answers: readonly Answer[]): Problem[] {
  const said = textsOfTheHelp().map(({ text }) => text)
  const listed = REFERENCE_PAGES.flatMap(namesInPage)
  return answers
    .filter(
      ({ name }) => !PLAIN_ANSWERS.includes(name) && !listed.includes(name),
    )
    .filter(
      ({ name }) =>
        !said.some(
          (text) => text.includes(`“${name}”`) || text.includes(`**${name}**`),
        ),
    )
    .map(({ name, at }) => ({
      text: `No text of the help says “${name}”, which is a button outside the listed windows.`,
      at,
    }))
}

/** The names that texts of the help may use: controls, choices, and the titles of menus. */
function namesInPage(page: ReferencePage): string[] {
  return page.groups.flatMap(({ title, entries }) => [
    ...(page === MENUS ? [title] : []),
    ...entries.flatMap(({ name, also = [], choices = [], covers }) => [
      // A title that the help made up is no name on a screen.
      ...(covers ?? [name]),
      ...also,
      ...choices,
    ]),
  ])
}

/** Every text of the help with marks in it, with the page it stands on. */
function textsOfTheHelp(): { page: string; text: string }[] {
  return [
    { page: 'every article about Settings', text: SETTINGS_HINT },
    ...ARTICLES.flatMap((article) =>
      textsOf(article).map((text) => ({ page: article.slug, text })),
    ),
    ...REFERENCE_PAGES.flatMap(({ slug, text, groups }) =>
      [
        text,
        ...groups.flatMap((group) => [
          group.text ?? '',
          ...group.entries.map((entry) => entry.text),
        ]),
      ].map((line) => ({ page: slug, text: line })),
    ),
    ...KEY_GROUPS.flatMap(({ text = '', entries }) =>
      [text, ...entries.map((entry) => entry.text)].map((line) => ({
        page: 'keys',
        text: line,
      })),
    ),
    ...AGENT_TOOLS.map(({ text = '' }) => ({ page: 'agent-tools', text })),
    ...AGENT_TOOL_LIST.flatMap(({ text, careful = '' }) => [
      { page: 'agent-tools', text },
      { page: 'agent-tools', text: careful },
    ]),
  ]
}

/** Prints the report; a red check names each thing to change. */
async function main(): Promise<void> {
  const repository = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../..',
  )
  const { counts, problems } = await checkHelp(repository)
  for (const { part, count } of counts)
    process.stdout.write(`${String(count).padStart(4)}  ${part}\n`)
  process.stdout.write(`${String(ARTICLES.length).padStart(4)}  Articles\n`)
  if (problems.length === 0) {
    process.stdout.write('The help is complete: 0 missing, 0 out of date.\n')
    return
  }
  for (const { text, at } of problems)
    process.stderr.write(`✗ ${text}${at ? `  (${at})` : ''}\n`)
  process.stderr.write(
    `\n${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}. The help is in apps/web/src/app/(site)/help/_content.\n`,
  )
  process.exitCode = 1
}

await main()
