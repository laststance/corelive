import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import {
  AppWindow,
  BellRing,
  Bot,
  ChevronsUpDown,
  CircleQuestionMark,
  CircleUserRound,
  Download,
  Folder,
  ListChecks,
  ListPlus,
  NotebookPen,
  Palette,
  Puzzle,
  Search,
  Wrench,
} from 'lucide-react'
import {
  createContext,
  Fragment,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

import { DRAG_REGION_STYLE, NO_DRAG_REGION_STYLE } from '../editor/dragRegion'

/** The sections, each group with a caption above its first one, so that a new person knows what the names belong to. */
const sections = [
  { name: 'Application', icon: AppWindow, caption: 'CoreLive' },
  { name: 'Appearance', icon: Palette, caption: null },
  { name: 'Shortcuts & sound', icon: BellRing, caption: null },
  { name: 'LiveEditor', icon: NotebookPen, caption: 'Writing' },
  { name: 'Finished lines', icon: ListChecks, caption: null },
  { name: 'Daily lines', icon: ListPlus, caption: null },
  { name: 'Categories', icon: Folder, caption: null },
  { name: 'AI agents', icon: Bot, caption: 'Connections' },
  { name: 'Chrome', icon: Puzzle, caption: null },
  { name: 'Updates', icon: Download, caption: 'More' },
  { name: 'Advanced', icon: Wrench, caption: null },
  { name: 'Help', icon: CircleQuestionMark, caption: null },
  { name: 'Account', icon: CircleUserRound, caption: null },
] as const

type Section = (typeof sections)[number]

/** Finds a section by its name, for the one that main remembers.
 * @example findSection('Account') // => 'Account'
 */
export const findSection = (
  name: string | null,
): SettingsSectionName | undefined =>
  sections.find((section) => section.name === name)?.name
export type SettingsSectionName = Section['name']
const CurrentSection = createContext<SettingsSectionName | 'standalone' | null>(
  'standalone',
)

/**
 * Keeps each mounted section in the layout only while its menu entry is selected.
 *
 * @example
 * const selected = useSettingsSectionSelected('Account')
 */
export function useSettingsSectionSelected(name: SettingsSectionName): boolean {
  const current = useContext(CurrentSection)
  return current === 'standalone' || name === current
}

// Electron also reports occlusion on macOS, which should pause visible-only effects without ending the visit.
function subscribeToVisibility(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange)
  return (): void => document.removeEventListener('visibilitychange', onChange)
}

/**
 * Guards effects that consume notices or move focus while the selected section can be seen.
 * An occluded macOS window retains its selected section and scroll position.
 *
 * @example
 * const visible = useSettingsSectionVisible('Account')
 */
export function useSettingsSectionVisible(name: SettingsSectionName): boolean {
  const selected = useSettingsSectionSelected(name)
  const documentVisible = useSyncExternalStore(
    subscribeToVisibility,
    () => document.visibilityState !== 'hidden',
  )
  return selected && documentVisible
}

/** Finds the sections whose names, sentences or settings have all words that somebody looks for.
 * All of them are in the page, also the ones that cannot be seen, so no list of words has to be kept.
 * @returns Their names, or null when nothing is looked for.
 * @example searchSections('dock') // => ['Application']
 */
function searchSections(query: string): SettingsSectionName[] | null {
  const words = query.toLocaleLowerCase('en').split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  return sections
    .filter(({ name }) => {
      const text = `${name} ${readSection(name)?.textContent ?? ''}`
      return words.every((word) => text.toLocaleLowerCase('en').includes(word))
    })
    .map(({ name }) => name)
}

/** Finds a section in the page by its heading.
 * @example readSection('Account')?.textContent
 */
const readSection = (name: SettingsSectionName): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('.settings-section')].find(
    (section) => section.querySelector('h2')?.textContent === name,
  )

/** Brings the first setting with the words into sight, once its section can be seen.
 * @example showMatch('Application', 'dock')
 */
function showMatch(name: SettingsSectionName, query: string): void {
  const [word = ''] = query.trim().toLocaleLowerCase('en').split(/\s+/)
  requestAnimationFrame(() =>
    [...(readSection(name)?.querySelectorAll('label, h3, summary') ?? [])]
      .find((label) =>
        label.textContent?.toLocaleLowerCase('en').includes(word),
      )
      ?.scrollIntoView({ block: 'center' }),
  )
}

/**
 * Shows where you are in the bundled Settings window and leads to the other sections.
 *
 * From 520px on, all sections stand at the left. A narrower window has a menu at the top instead.
 * Both change the same section, so nothing is lost when the window changes its size. Children stay
 * mounted. A null section means that {@link cover} stands in the place of those controls.
 *
 * @example
 * <SettingsNavigation section={section} onSelect={setSection}>{controls}</SettingsNavigation>
 */
export function SettingsNavigation({
  children,
  cover,
  section,
  onSelect,
  unsaved = null,
}: {
  children: ReactNode
  /** Sync details, which stands in the place of the controls while no section is selected. */
  cover?: ReactNode
  section: SettingsSectionName | null
  onSelect: (section: SettingsSectionName) => void
  /** A section whose changes still wait for Save. */
  unsaved?: SettingsSectionName | null
}) {
  // Sync details belongs to Account and leads back there.
  const current = section ?? 'Account'
  const selected = sections.find(({ name }) => name === current) ?? sections[0]
  const Icon = selected.icon
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<SettingsSectionName[] | null>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const listed = sections.filter(({ name }) => found?.includes(name) ?? true)
  const select = (name: SettingsSectionName): void => {
    onSelect(name)
    window.scrollTo(0, 0)
    if (found) showMatch(name, query)
  }
  const search = (text: string): void => {
    setQuery(text)
    setFound(searchSections(text))
  }
  useCycleEffect(() => {
    const onFind = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'f' || !event.metaKey || event.shiftKey) return
      // A narrow window has only the menu of the sections.
      if (searchField.current?.checkVisibility?.() === false) return
      event.preventDefault()
      searchField.current?.select()
      searchField.current?.focus()
    }
    window.addEventListener('keydown', onFind)
    return (): void => window.removeEventListener('keydown', onFind)
  }, [])
  /** The sections are one stop of the Tab key; the arrow keys go through them.
   * @example <nav onKeyDown={moveWithArrows} />
   */
  const moveWithArrows = (event: KeyboardEvent<HTMLElement>): void => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    // The menu of a narrow window has its own arrow keys.
    if (step === undefined || !(event.target instanceof HTMLButtonElement))
      return
    event.preventDefault()
    const buttons = [...event.currentTarget.querySelectorAll('button')]
    const index = buttons.indexOf(event.target) + step
    const next = listed[index]
    const button = buttons[index]
    if (!next || !button) return
    select(next.name)
    button.focus()
  }
  return (
    <CurrentSection value={section}>
      <div className="min-[520px]:grid min-[520px]:grid-cols-[192px_minmax(0,1fr)]">
        <nav
          aria-label="Settings sections"
          data-covered={section === null || undefined}
          onKeyDown={moveWithArrows}
          // The window shows no title bar, so everything between the sections moves it. Its buttons stand in the
          // free corner above them, and in a low window the sections scroll away under it.
          style={DRAG_REGION_STYLE}
          // A narrow window has only the menu here, and Sync details its own way back.
          className="data-covered:max-[519px]:hidden sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background py-2 pl-[84px] pr-4 text-sm font-medium min-[520px]:h-dvh min-[520px]:scroll-pt-10 min-[520px]:flex-col min-[520px]:items-stretch min-[520px]:gap-0.5 min-[520px]:self-start min-[520px]:overflow-y-auto min-[520px]:border-b-0 min-[520px]:border-r min-[520px]:p-2 min-[520px]:pt-0 min-[520px]:before:sticky min-[520px]:before:top-0 min-[520px]:before:z-10 min-[520px]:before:-mx-2 min-[520px]:before:h-[38px] min-[520px]:before:shrink-0 min-[520px]:before:bg-background"
        >
          <h1 className="font-semibold min-[520px]:sr-only">Settings</h1>
          <div
            className="relative mb-1 max-[519px]:hidden"
            style={NO_DRAG_REGION_STYLE}
          >
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              ref={searchField}
              type="search"
              aria-label="Search settings"
              placeholder="Search"
              title="Search settings (⌘F)"
              value={query}
              maxLength={60}
              spellCheck={false}
              onChange={(event) => search(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                const [first] = listed
                if (event.key === 'Enter' && found && first) select(first.name)
                // The first Escape empties the field; only the next one puts the window away.
                if (event.key !== 'Escape' || query === '') return
                event.preventDefault()
                search('')
              }}
              className="border-control-border block h-8 w-full rounded-md border bg-background pl-8 pr-2 text-sm font-normal outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
            />
          </div>
          {listed.length === 0 && (
            <p
              role="status"
              className="type-small px-2.5 pt-1 font-normal text-muted-foreground max-[519px]:hidden"
            >
              No setting has “{query.trim()}” in it.
            </p>
          )}
          {listed.map(({ name, icon: SectionIcon, caption }) => (
            <Fragment key={name}>
              {caption && !found && (
                <p
                  // The names of the sections say enough to a screen reader, which reads them in one list.
                  aria-hidden="true"
                  className="type-small px-2.5 pb-0.5 pt-3 font-normal text-muted-foreground first-of-type:pt-1 max-[519px]:hidden"
                >
                  {caption}
                </p>
              )}
              <Button
                variant="ghost"
                aria-current={name === current ? 'page' : undefined}
                // A search can leave out the section that is open.
                tabIndex={
                  name === current ||
                  (!listed.includes(selected) && name === listed[0]?.name)
                    ? 0
                    : -1
                }
                className="pointer-coarse:h-11 h-8 justify-start gap-2 px-2.5 aria-[current=page]:bg-accent max-[519px]:hidden"
                style={NO_DRAG_REGION_STYLE}
                onClick={() => select(name)}
              >
                <SectionIcon
                  aria-hidden="true"
                  className="text-muted-foreground"
                />
                {name}
                {name === unsaved && (
                  <span className="ml-auto text-xs font-normal text-muted-foreground">
                    Not saved
                  </span>
                )}
              </Button>
            </Fragment>
          ))}
          <label
            hidden={section === null}
            style={NO_DRAG_REGION_STYLE}
            className="relative inline-flex min-w-0 items-center rounded-lg bg-muted min-[520px]:hidden"
          >
            <Icon
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 size-4"
            />
            <select
              aria-label="Current settings section"
              className="pointer-coarse:min-h-11 min-h-9 min-w-0 cursor-pointer appearance-none rounded-lg bg-transparent pl-9 pr-8 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring"
              value={selected.name}
              onChange={(event) => {
                const next = sections[event.currentTarget.selectedIndex]
                if (next) select(next.name)
              }}
            >
              {sections.map(({ name }) => (
                <option key={name} value={name}>
                  {name === unsaved ? `${name} (not saved)` : name}
                </option>
              ))}
            </select>
            <ChevronsUpDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 size-3.5"
            />
          </label>
        </nav>
        {cover && <div className="min-w-0">{cover}</div>}
        <div
          hidden={section === null}
          className="mx-auto w-full max-w-2xl px-4 pb-10 pt-5 min-[520px]:px-6"
        >
          {children}
        </div>
      </div>
    </CurrentSection>
  )
}
