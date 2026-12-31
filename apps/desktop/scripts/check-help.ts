/**
 * Fails when the help on the website and the app differ.
 *
 * It reads the menus, the agent tools and the controls of every window from the code, and compares
 * them with the help in `apps/web/src/app/(site)/help/_content`, in both directions. A new setting,
 * menu item, button or tool without help is an error, and so is help for one that is gone.
 *
 * `pnpm check:help` starts it. `pnpm validate` and the Lint workflow run it for every change.
 *
 * @module check-help
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  AGENT_TOOL_LIST,
  ARTICLES,
  helpAddresses,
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
import type { ReferencePage } from '../../web/src/app/(site)/help/_content/types'

import {
  checkArticles,
  checkWords,
  compareMenus,
  compareTools,
  compareWindow,
  macKeys,
  type Problem,
} from './help/compareHelp'
import { findUnreadMenus, readMenus } from './help/readMenus'
import { readTexts } from './help/readTexts'
import { WindowReader } from './help/readWindow'

/** The page that lists the controls of each window document of the Mac app. */
const PAGE_OF_DOCUMENT: Readonly<Record<string, ReferencePage>> = {
  'index.html': LIVE_EDITOR,
  'settings.html': MAC_SETTINGS,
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
  return readdirSync(folder)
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

/** Finds the pages of the Dashboard, with the frame around them. */
function readDashboardPages(repository: string): string[] {
  const folder = join(repository, 'apps/web/src/app/(main)')
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => /(^|\/)(page|layout)\.tsx$/.test(file))
    .map((file) => relative(repository, join(folder, file)))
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
  const names = new Set<string>(REFERENCE_PAGES.flatMap(namesInPage))

  const reader = new WindowReader(repository)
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
    ...compareTools(AGENT_TOOLS, tools),
    ...compareKeys({ ...firstKeys, chrome: readChromeKey(repository) }),
  )
  counts.push(
    { part: MENUS.title, count: items.length },
    { part: 'Tools for AI agents', count: tools.size },
  )

  const addresses = new Set(helpAddresses())
  problems.push(
    ...checkArticles(ARTICLES, addresses),
    ...checkWords(textsOfTheHelp(), {
      names,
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
    ...ARTICLES.flatMap(
      ({ slug, answer, steps = [], points = [], notes = [] }) =>
        [answer, ...steps, ...points, ...notes].map((text) => ({
          page: slug,
          text,
        })),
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
    ...AGENT_TOOL_LIST.map(({ text }) => ({ page: 'agent-tools', text })),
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
