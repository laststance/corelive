/**
 * Compares the help with what the app really has.
 *
 * Only plain data goes in and only problems come out, so the tests need no app and no website.
 *
 * @module compareHelp
 */
import { parseInline } from '../../../web/src/app/(site)/help/_content/parseInline'
import type {
  AgentToolGroup,
  Article,
  ReferenceEntry,
  ReferencePage,
} from '../../../web/src/app/(site)/help/_content/types'

import type { MenuItem } from './readMenus'
import type { Control } from './readWindow'

/** One thing that a person has to change in the help. */
export interface Problem {
  /** What is wrong, for people who read a red check. */
  text: string
  /** Where it is in the code of the app, when it is there. */
  at?: string
}

/** The Mac spelling of an Electron key. */
const KEY_SIGNS: Readonly<Record<string, string>> = {
  Alt: '⌥',
  CmdOrCtrl: '⌘',
  Command: '⌘',
  CommandOrControl: '⌘',
  Control: '⌃',
  Ctrl: '⌃',
  Plus: '+',
  // The help names this key as it is printed on most keyboards, and shows the word of a Mac.
  Return: 'Enter',
  Shift: '⇧',
}
/** The order in which a Mac shows the signs. */
const SIGN_ORDER = '⌃⌥⇧⌘'

/**
 * Writes a key as the menus of a Mac show it.
 * @param accelerator - Electron's spelling.
 * @returns Signs in Apple's order, then the key; an empty text for no key.
 * @example macKeys('Shift+CmdOrCtrl+S') // => '⇧⌘S'
 */
export function macKeys(accelerator: string): string {
  const signs = accelerator.split('+').map((part) => KEY_SIGNS[part] ?? part)
  const isModifier = (sign: string): boolean => SIGN_ORDER.includes(sign)
  return [
    ...signs
      .filter((sign) => sign !== '' && isModifier(sign))
      .sort(
        (left, right) => SIGN_ORDER.indexOf(left) - SIGN_ORDER.indexOf(right),
      ),
    ...signs.filter((sign) => !isModifier(sign)),
  ].join('')
}

/** All names that one entry answers for. */
const namesOf = ({ name, covers, also }: ReferenceEntry): string[] => [
  ...(covers ?? [name]),
  ...(also ?? []),
]

/** A name such as `Saving…` only says that the same button is at work. `Open…` is a name of its own. */
const isBusyName = (name: string, names: readonly string[]): boolean =>
  /^\w+ing\b.*…$/.test(name) && names.some((other) => !other.endsWith('…'))

const once = (texts: string[]): string[] => [...new Set(texts)]

/** `Daily lines (not saved)` is the choice Daily lines while something is not saved. */
const withoutState = (choice: string): string =>
  choice.replace(/ \([^)]+\)$/, '')

/**
 * Compares the page of a window with the controls that its source has.
 * @param page - The reference page.
 * @param controls - What {@link WindowReader} found.
 * @returns A problem for each control without an entry, and for each name that no control has.
 * @example compareWindow(MAC_SETTINGS, controls) // => []
 */
export function compareWindow(
  page: ReferencePage,
  controls: readonly Control[],
): Problem[] {
  const entries = page.groups.flatMap((group) => group.entries)
  const written = new Set(entries.flatMap(namesOf))
  const choices = new Set(entries.flatMap((entry) => entry.choices ?? []))
  const fromData = new Set(entries.flatMap((entry) => entry.fromData ?? []))

  const missing = controls.flatMap(({ kind, names, unread, at }): Problem[] => {
    // A control can have a name that is known and another one that is not.
    const unanswered =
      unread === null || fromData.has(unread)
        ? []
        : [
            {
              text: `${page.slug}: this name is not in the source: ${unread}. When it is the person's own data, add this text to \`fromData\` of an entry.`,
              at,
            },
          ]
    const unwritten = names
      .filter((name) => !isBusyName(name, names))
      .filter(
        (name) =>
          !written.has(name) &&
          !(kind === 'choice' && choices.has(withoutState(name))),
      )
      .map((name) => ({
        text: `${page.slug}: the help does not have ${kind === 'choice' ? 'the choice ' : ''}“${name}”.`,
        at,
      }))
    return [...unanswered, ...unwritten]
  })

  const existing = new Set(
    controls.flatMap(({ kind, names }) =>
      kind === 'choice' ? [...names, ...names.map(withoutState)] : names,
    ),
  )
  const existingData = new Set(controls.map(({ unread }) => unread))
  const gone = [
    ...[...written, ...choices]
      .filter((name) => !existing.has(name))
      .map((name) => `${page.slug}: “${name}” does not exist any more.`),
    ...[...fromData]
      .filter((expression) => !existingData.has(expression))
      .map(
        (expression) =>
          `${page.slug}: \`fromData\` names ${expression}, and no control uses it.`,
      ),
  ]
  return dedupe([...missing, ...gone.map((text) => ({ text }))])
}

/**
 * Compares the page of the menus with the items of the real menus, including their keys.
 * @example compareMenus(MENUS, items) // => []
 */
export function compareMenus(
  page: ReferencePage,
  items: readonly MenuItem[],
): Problem[] {
  const written = page.groups.flatMap(({ title, entries }) =>
    entries.map(({ name, keys = '' }) => ({ menu: title, name, keys })),
  )
  return dedupe([
    ...items.flatMap(({ menu, name, accelerator }): Problem[] => {
      const entry = written.find(
        (candidate) => candidate.menu === menu && candidate.name === name,
      )
      if (!entry)
        return [
          { text: `${page.slug}: the help does not have ${menu} > ${name}.` },
        ]
      const keys = macKeys(accelerator)
      // The help puts a space before a word, as in "⌘ Enter".
      return entry.keys.replace(' ', '') === keys
        ? []
        : [
            {
              text: `${page.slug}: ${menu} > ${name} has ${keys || 'no key'}, and the help says ${entry.keys || 'no key'}.`,
            },
          ]
    }),
    ...written
      .filter(
        ({ menu, name }) =>
          !items.some((item) => item.menu === menu && item.name === name),
      )
      .map(({ menu, name }) => ({
        text: `${page.slug}: ${menu} > ${name} does not exist any more.`,
      })),
  ])
}

/**
 * Compares the page of the agent tools with the tools that an agent gets.
 * @example compareTools(AGENT_TOOLS, tools) // => []
 */
export function compareTools(
  groups: readonly AgentToolGroup[],
  tools: ReadonlyMap<string, { readOnly: boolean }>,
): Problem[] {
  const written = groups.flatMap((group) => group.tools)
  const names = written.map(({ name }) => name)
  return [
    ...[...tools.keys()]
      .filter((name) => !names.includes(name))
      .map((name) => ({
        text: `agent-tools: the help does not have the tool ${name}.`,
      })),
    ...names
      .filter((name, index) => names.indexOf(name) !== index)
      .map((name) => ({ text: `agent-tools: ${name} is there twice.` })),
    ...written.flatMap(({ name, onlyReads = false }): Problem[] => {
      const tool = tools.get(name)
      if (!tool)
        return [{ text: `agent-tools: ${name} does not exist any more.` }]
      return tool.readOnly === onlyReads
        ? []
        : [
            {
              text: `agent-tools: ${name} ${tool.readOnly ? 'only reads, and the help does not say so' : 'can change something, and the help says that it only reads'}.`,
            },
          ]
    }),
  ]
}

/** What the texts of the help may refer to. */
interface KnownWords {
  /** Names of controls, menus and choices. */
  names: ReadonlySet<string>
  /** Every key on the page of all keys, and the ones that belong to macOS. */
  keys: ReadonlySet<string>
  /** Everything that the app can show, as {@link readTexts} returns it. */
  texts: string
  /** Addresses of help pages, with their anchors. */
  addresses: ReadonlySet<string>
}

/**
 * Checks the names, quoted messages and links inside the texts of the help.
 * @param texts - Each text with the page it stands on.
 * @returns A problem for each word that the app or the help does not have.
 * @example checkWords([{ page: 'undo', text: 'Open **Details**.' }], known) // => []
 */
export function checkWords(
  texts: readonly { page: string; text: string }[],
  { names, keys, texts: shown, addresses }: KnownWords,
): Problem[] {
  return dedupe(
    texts.flatMap(({ page, text }) =>
      parseInline(text).flatMap((piece): Problem[] => {
        if (piece.kind === 'name')
          return piece.text
            .split(' ▸ ')
            .filter((name) => !names.has(name))
            .map((name) => ({
              text: `${page}: **${name}** is on no screen of CoreLive.`,
            }))
        if (piece.kind === 'keys' && !keys.has(piece.text))
          return [
            {
              text: `${page}: ${piece.text} is not on the page of all keys.`,
            },
          ]
        if (piece.kind === 'message' && !shown.includes(piece.text))
          return [{ text: `${page}: CoreLive never shows “${piece.text}”.` }]
        if (
          piece.kind === 'link' &&
          piece.href.startsWith('/help') &&
          !addresses.has(piece.href)
        )
          return [{ text: `${page}: the link ${piece.href} leads nowhere.` }]
        return []
      }),
    ),
  )
}

/**
 * Checks that every article answers one question, and that its related pages exist.
 * @example checkArticles(articles, addresses) // => []
 */
export function checkArticles(
  articles: readonly Article[],
  addresses: ReadonlySet<string>,
): Problem[] {
  const slugs = articles.map(({ slug }) => slug)
  return articles.flatMap(
    ({ slug, question, related, explains = [] }, index) => [
      ...(slugs.indexOf(slug) === index
        ? []
        : [{ text: `${slug}: two articles have this address.` }]),
      ...(question.endsWith('?')
        ? []
        : [{ text: `${slug}: the title is no question.` }]),
      ...(related.length > 0
        ? []
        : [{ text: `${slug}: the article leads to no other page.` }]),
      ...once([...related])
        .filter((target) => !addresses.has(`/help/${target}`))
        .map((target) => ({
          text: `${slug}: the related page ${target} does not exist.`,
        })),
      ...explains
        .filter((row) => !addresses.has(`/help/reference/${row}`))
        .map((row) => ({
          text: `${slug}: the row ${row}, which the article explains, does not exist.`,
        })),
      ...explains
        .filter((row) =>
          articles
            .slice(0, index)
            .some((other) => other.explains?.includes(row)),
        )
        .map((row) => ({
          text: `${slug}: another article explains the row ${row} already.`,
        })),
      ...(related.includes(slug)
        ? [{ text: `${slug}: the article is related to itself.` }]
        : []),
    ],
  )
}

/** How the help calls a control that has no name on the screen, by its name for screen readers. */
const SPOKEN_NAMES: Readonly<Record<string, string>> = {
  'Current settings section': 'at the top',
  'Writing category': 'at the top left',
  Hana: 'Your name',
  November: 'A day in Activity',
  'Connect Codex': 'Click **Connect** beside',
  December: 'Click a day',
  'Options and help': 'Click ⋯ at the top right',
}

/**
 * Checks that the number on a picture points at the thing that the step with this number is about.
 *
 * A picture beside the rows of a page has the numbers of the rows. A picture without numbers shows
 * how something looks afterwards, and is left out.
 * @param articles - All articles with the pictures that they show.
 * @param pages - The reference pages with theirs.
 * @param marksOf - The numbers on a picture, with the names of what they point at.
 * @example checkPictures(ARTICLES, REFERENCE_PAGES, (name) => PICTURE_SCENES[name]?.marks) // => []
 */
export function checkPictures(
  articles: readonly Article[],
  pages: readonly ReferencePage[],
  marksOf: (picture: string) => Readonly<Record<number, string>> | undefined,
): Problem[] {
  const inArticles = articles.flatMap(({ slug, picture, steps, ways = [] }) =>
    [
      // Without steps of its own, the picture belongs to the first part that has some.
      {
        picture,
        steps: steps ?? ways.find(({ steps: inside }) => inside)?.steps ?? [],
      },
      ...ways.map((way) => ({ picture: way.picture, steps: way.steps ?? [] })),
      // A picture in a step has the numbers of the steps around it.
      ...[steps ?? [], ...ways.map(({ steps: inside = [] }) => inside)].flatMap(
        (list) =>
          list.flatMap((step) =>
            typeof step === 'string'
              ? []
              : [{ picture: step.picture, steps: list }],
          ),
      ),
    ].flatMap(({ picture: shown, steps: numbered }) =>
      Object.entries((shown && marksOf(shown)) ?? {}).flatMap(
        ([number, name]) => {
          const step = numbered[Number(number) - 1]
          const text = typeof step === 'string' ? step : step?.text
          const spoken =
            SPOKEN_NAMES[name] ??
            name.replace(/^(field|section|title|text|line):/, '')
          return text?.includes(spoken)
            ? []
            : [
                {
                  text: `${slug}: the number ${number} on the picture ${shown} points at “${name}”, but step ${number} does not name it.`,
                },
              ]
        },
      ),
    ),
  )
  const inPages = pages.flatMap(({ slug, picture, groups }) => {
    const marks = Object.entries((picture && marksOf(picture)) ?? {})
    const rows = groups.flatMap(({ entries }) => entries)
    return [
      ...marks
        .filter(
          ([number, name]) =>
            !rows.some(
              ({ mark, name: shown, covers = [] }) =>
                mark === Number(number) &&
                [...shown.split(', '), ...covers].some(
                  (each) => each === name || each === SPOKEN_NAMES[name],
                ),
            ),
        )
        .map(([number, name]) => ({
          text: `${slug}: the number ${number} on the picture ${picture} points at “${name}”, but the row with this number does not have the name.`,
        })),
      ...rows
        .filter(
          ({ mark }) =>
            mark !== undefined &&
            !marks.some(([number]) => Number(number) === mark),
        )
        .map(({ name, mark }) => ({
          text: `${slug}: the row “${name}” has the number ${mark}, which is on no picture.`,
        })),
    ]
  })
  return [...inArticles, ...inPages]
}

/** Drops problems that are the same, such as a button that several files draw. */
function dedupe(problems: Problem[]): Problem[] {
  return problems.filter(
    ({ text }, index) =>
      problems.findIndex((other) => other.text === text) === index,
  )
}
