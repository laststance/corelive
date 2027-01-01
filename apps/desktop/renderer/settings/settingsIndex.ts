/**
 * The sections of the Settings window, and every setting with the words that people call it by.
 *
 * {@link SettingsNavigation} lists the sections and searches the settings. A row takes its `id` and its
 * name from here ({@link SettingRow}), so a setting without words does not compile.
 *
 * @module renderer/settings/settingsIndex
 */
import type { HelpArticle } from '@corelive/desktop-contract/constants'

interface SectionEntry {
  name: string
  /** The help article that the section leads to. */
  article: HelpArticle
}

/** What a person looks for, in the order of the list. */
export const SECTIONS = [
  { name: 'General', article: 'dock-and-menu-bar' },
  { name: 'Appearance', article: 'theme-and-text' },
  { name: 'LiveEditor', article: 'keep-the-window' },
  { name: 'Shortcuts & sound', article: 'open-from-any-app' },
  { name: 'Daily lines', article: 'daily-lines' },
  { name: 'Categories', article: 'categories' },
  { name: 'Connections', article: 'ai-agents' },
  { name: 'Account', article: 'account' },
] as const satisfies readonly SectionEntry[]

export type SettingsSectionName = (typeof SECTIONS)[number]['name']

interface SettingEntry {
  section: SettingsSectionName
  name: string
  /** What somebody types who does not know the name. */
  words: string
}

export const SETTINGS = {
  'show-in-dock': {
    section: 'General',
    name: 'Show in Dock',
    words: 'hide app icon',
  },
  'show-in-menu-bar': {
    section: 'General',
    name: 'Show in menu bar',
    words: 'hide icon tray status top menubar',
  },
  'start-at-login': {
    section: 'General',
    name: 'Start at login',
    words: 'launch startup autostart automatically open boot items',
  },
  'applications-folder': {
    section: 'General',
    name: 'Applications folder',
    words: 'move install dmg downloads',
  },
  updates: {
    section: 'General',
    name: 'Updates',
    words: 'check upgrade version new release download about',
  },
  'settings-window-size': {
    section: 'General',
    name: 'Size of this window',
    words: 'settings reset resize width height default',
  },
  'settings-file': {
    section: 'General',
    name: 'Settings file',
    words: 'config.json configuration preferences advanced edit',
  },
  'theme-mode': {
    section: 'Appearance',
    name: 'Mode',
    words: 'theme light dark night system colors',
  },
  'theme-palette': {
    section: 'Appearance',
    name: 'Palette',
    words: 'theme colors colours skin background accent calendar',
  },
  'live-editor-font': {
    section: 'Appearance',
    name: 'Font',
    words: 'typeface monospace sans-serif serif text',
  },
  'live-editor-font-size': {
    section: 'Appearance',
    name: 'Font size',
    words: 'text bigger larger smaller zoom',
  },
  'live-editor-text-color': {
    section: 'Appearance',
    name: 'Text color',
    words: 'colour font custom soft accent ink',
  },
  'live-editor-opacity': {
    section: 'Appearance',
    name: 'Window opacity',
    words: 'transparent transparency translucent see through glass',
  },
  'show-on-all-desktops': {
    section: 'LiveEditor',
    name: 'Show on all desktops',
    words: 'spaces fullscreen full screen every follow mission control',
  },
  'keep-on-top': {
    section: 'LiveEditor',
    name: 'Keep on top',
    words: 'always pin float above front window',
  },
  'hide-when-switching-apps': {
    section: 'LiveEditor',
    name: 'Hide when switching apps',
    words: 'auto disappear close focus background window',
  },
  'live-editor-compact-header': {
    section: 'LiveEditor',
    name: 'Compact Header',
    words: 'small toolbar buttons height room',
  },
  'live-editor-show-status': {
    section: 'LiveEditor',
    name: 'Show save and sync status',
    words: 'saved footer bottom line',
  },
  'show-today-ember': {
    section: 'LiveEditor',
    name: 'Show Today Ember',
    words: 'square count counter number finished',
  },
  'live-editor-clear-on-complete': {
    section: 'LiveEditor',
    name: 'Clear finished lines',
    words: 'remove hide delete completed done automatically strikethrough',
  },
  'live-editor-clear-delay': {
    section: 'LiveEditor',
    name: 'Clear delay',
    words: 'time wait seconds finished remove',
  },
  'live-editor-toast-duration': {
    section: 'LiveEditor',
    name: 'Show Undo for',
    words: 'time seconds finished reopen',
  },
  shortcut: {
    section: 'Shortcuts & sound',
    name: 'Shortcut',
    words: 'keyboard hotkey keys keybinding global toggle show hide open',
  },
  'second-shortcut': {
    section: 'Shortcuts & sound',
    name: 'Second shortcut',
    words: 'keyboard hotkey keys keybinding other',
  },
  'sound-when-live-editor-opens': {
    section: 'Shortcuts & sound',
    name: 'Sound when LiveEditor opens',
    words: 'mute silent quiet audio noise volume',
  },
  'which-sound': {
    section: 'Shortcuts & sound',
    name: 'Which sound',
    words: 'audio preview shuffle choose',
  },
  'daily-lines': {
    section: 'Daily lines',
    name: 'Daily lines',
    words: 'every day routine habits repeat recurring template automatic',
  },
  categories: {
    section: 'Categories',
    name: 'Categories',
    words:
      'category new create rename delete color colour folders lists projects tags notes subcategory inside',
  },
  'ai-agents': {
    section: 'Connections',
    name: 'AI agents',
    words: 'mcp claude code codex cursor gemini antigravity devin assistant',
  },
  'chrome-extension': {
    section: 'Connections',
    name: 'Chrome extension',
    words: 'browser web page plugin add-on',
  },
  account: {
    section: 'Account',
    name: 'Account',
    words:
      'sign in signin log login out logout email password dashboard website cloud profile',
  },
  'sync-details': {
    section: 'Account',
    name: 'Sync details',
    words: 'synchronize conflicts history cloud',
  },
} as const satisfies Record<string, SettingEntry>

export type SettingId = keyof typeof SETTINGS
/** The name on the screen of one setting. */
export type SettingName<Id extends SettingId> = (typeof SETTINGS)[Id]['name']

/** One setting that a search found. */
export interface FoundSetting {
  id: SettingId
  name: string
  section: SettingsSectionName
}

const ALL_SETTINGS = (
  Object.entries(SETTINGS) as [SettingId, SettingEntry][]
).map(([id, entry]) => ({ id, ...entry }))

/** Finds a place in Settings that main names: a section, or a setting such as `updates`.
 * @returns The section and the setting in it, or null for a name that nobody knows.
 * @example findPlace('updates') // => { section: 'General', setting: 'updates' }
 */
export function findPlace(
  name: string | null,
): { section: SettingsSectionName; setting: SettingId | null } | null {
  const section = SECTIONS.find((entry) => entry.name === name)
  if (section) return { section: section.name, setting: null }
  const setting = ALL_SETTINGS.find(({ id }) => id === name)
  return setting ? { section: setting.section, setting: setting.id } : null
}

/** Finds the settings whose name, section or words begin like every word of the query.
 * A setting whose own name has the first word comes before the others.
 * @example searchSettings('hotkey').map(({ name }) => name) // => ['Shortcut', 'Second shortcut']
 */
export function searchSettings(query: string): FoundSetting[] {
  const wanted = query.toLocaleLowerCase('en').split(/\s+/).filter(Boolean)
  const [first] = wanted
  if (first === undefined) return []
  const has = (text: string, word: string): boolean =>
    ` ${text.toLocaleLowerCase('en')}`.includes(` ${word}`)
  return ALL_SETTINGS.filter(({ name, section, words }) =>
    wanted.every((word) => has(`${name} ${section} ${words}`, word)),
  )
    .sort(
      (one, other) =>
        Number(has(other.name, first)) - Number(has(one.name, first)),
    )
    .map(({ id, name, section }) => ({ id, name, section }))
}

/** Finds the row of a setting in the page. Some are only there while they can be used.
 * @example findRow('start-at-login') // => null outside the Applications folder
 */
export const findRow = (id: SettingId): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-setting="${id}"]`)

/** How long a row that was looked for stays marked. */
const MARK_MS = 2_000
/** The control of a row. Its Reset goes away with a press, and a closed choice of a group has -1. */
const CONTROL =
  ':is(button, input, select, textarea, [tabindex="0"]):not([tabindex="-1"], [data-reset], :disabled)'

/** Brings a setting into sight and marks it for a moment.
 * {@link SettingsNavigation} calls it for a search, and the page for a menu that leads to one setting.
 * @param takesFocus - Gives its control the focus too. Without a search nobody waits for that.
 * @example showSetting('theme-palette', true)
 */
export function showSetting(id: SettingId, takesFocus = false): void {
  // Its section is drawn in the next frame.
  requestAnimationFrame(() => {
    const row = findRow(id)
    if (!row) return
    const isSection = row.matches('.settings-section')
    row.scrollIntoView({ block: isSection ? 'start' : 'center' })
    const control = isSection
      ? row.querySelector<HTMLElement>('h2')
      : row.querySelector<HTMLElement>(CONTROL)
    if (takesFocus) control?.focus({ preventScroll: true })
    // A whole section needs no mark: nothing else is there.
    if (isSection) return
    row.dataset.found = 'true'
    setTimeout(() => delete row.dataset.found, MARK_MS)
  })
}
