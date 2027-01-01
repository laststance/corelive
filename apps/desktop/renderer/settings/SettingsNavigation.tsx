import type { HelpArticle } from '@corelive/desktop-contract/constants'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import {
  AppWindow,
  ArrowUpRight,
  BellRing,
  ChevronsUpDown,
  CircleUserRound,
  Folder,
  ListPlus,
  NotebookPen,
  Palette,
  Puzzle,
  Search,
  type LucideIcon,
} from 'lucide-react'
import {
  createContext,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

import { DRAG_REGION_STYLE, NO_DRAG_REGION_STYLE } from '../editor/dragRegion'

import {
  findRow,
  searchSettings,
  SECTIONS,
  showSetting,
  type FoundSetting,
  type SettingsSectionName,
} from './settingsIndex'

const SECTION_ICONS: Record<SettingsSectionName, LucideIcon> = {
  General: AppWindow,
  Appearance: Palette,
  LiveEditor: NotebookPen,
  'Shortcuts & sound': BellRing,
  'Daily lines': ListPlus,
  Categories: Folder,
  Connections: Puzzle,
  Account: CircleUserRound,
}

/** Opens the help in the browser.
 * @param article - One article of it, or null for its first page.
 * @example openHelp('daily-lines')
 */
export const openHelp = (article: HelpArticle | null): void =>
  void window.settingsAPI?.settings
    .openDocumentation(article)
    .catch(() => undefined)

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

/**
 * Shows where you are in the bundled Settings window and leads to the other sections.
 *
 * From 520px on, all sections stand at the left. A narrower window has a menu at the top instead.
 * Both change the same section, so nothing is lost when the window changes its size. Children stay
 * mounted. A null section means that {@link cover} stands in the place of those controls.
 *
 * The search is above the sections in every width. While it has words, the settings that fit stand in
 * the place of the sections, and a press goes to the setting itself.
 *
 * @example
 * <SettingsNavigation section={section} onSelect={setSection}>{controls}</SettingsNavigation>
 */
export function SettingsNavigation({
  children,
  cover,
  section,
  onSelect,
  unsaved = [],
}: {
  children: ReactNode
  /** Sync details, which stands in the place of the controls while no section is selected. */
  cover?: ReactNode
  section: SettingsSectionName | null
  onSelect: (section: SettingsSectionName) => void
  /** The sections whose changes still wait for Save. */
  unsaved?: readonly SettingsSectionName[]
}) {
  // Sync details belongs to Account and leads back there.
  const current = section ?? 'Account'
  const CurrentIcon = SECTION_ICONS[current]
  const [query, setQuery] = useState('')
  /** Null while nobody searches. */
  const [found, setFound] = useState<FoundSetting[] | null>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const select = (name: SettingsSectionName): void => {
    onSelect(name)
    window.scrollTo(0, 0)
  }
  const search = (text: string): void => {
    setQuery(text)
    // A setting that this Mac cannot use now has no row, so nobody is sent to an empty place.
    setFound(
      text.trim() === ''
        ? null
        : searchSettings(text).filter(({ id }) => findRow(id) !== null),
    )
  }
  const open = ({ id, section: place }: FoundSetting): void => {
    search('')
    select(place)
    showSetting(id, true)
  }
  useCycleEffect(() => {
    const onFind = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'f' || !event.metaKey || event.shiftKey) return
      event.preventDefault()
      searchField.current?.select()
      searchField.current?.focus()
    }
    window.addEventListener('keydown', onFind)
    return (): void => window.removeEventListener('keydown', onFind)
  }, [])
  /** The sections are one stop of the Tab key; the arrow keys go through them, and through what a search found.
   * @example <nav onKeyDown={handleKeys} />
   */
  const handleKeys = (event: KeyboardEvent<HTMLElement>): void => {
    // The first Escape ends the search, also from a setting that was found. Only the next one puts the window away.
    if (
      event.key === 'Escape' &&
      query !== '' &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      search('')
      searchField.current?.focus()
      return
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    // The menu of a narrow window has its own arrow keys.
    if (step === undefined || event.target instanceof HTMLSelectElement) return
    const buttons = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[data-entry]'),
    ]
    // From the search field, the arrow down goes to the first one.
    const next = buttons[buttons.indexOf(event.target as HTMLElement) + step]
    if (!next) return
    event.preventDefault()
    next.focus()
    // A section opens with the arrow key. A setting that was found waits for Return.
    if (!found) next.click()
  }
  return (
    <CurrentSection value={section}>
      <div className="min-[520px]:grid min-[520px]:grid-cols-[192px_minmax(0,1fr)]">
        <nav
          aria-label="Settings sections"
          data-covered={section === null || undefined}
          onKeyDown={handleKeys}
          // The window shows no title bar, so everything between the sections moves it. Its buttons stand in the
          // free corner above them, and in a low window the sections scroll away under it.
          style={DRAG_REGION_STYLE}
          // A narrow window has the menu and the search here, and Sync details its own way back.
          className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-background px-4 py-2 text-sm font-medium data-covered:max-[519px]:hidden min-[520px]:h-dvh min-[520px]:scroll-pt-10 min-[520px]:flex-col min-[520px]:flex-nowrap min-[520px]:items-stretch min-[520px]:gap-0.5 min-[520px]:self-start min-[520px]:overflow-y-auto min-[520px]:border-r min-[520px]:border-b-0 min-[520px]:p-2 min-[520px]:pt-0 min-[520px]:before:sticky min-[520px]:before:top-0 min-[520px]:before:z-10 min-[520px]:before:-mx-2 min-[520px]:before:h-[38px] min-[520px]:before:shrink-0 min-[520px]:before:bg-background"
        >
          <h1 className="sr-only">Settings</h1>
          <label
            hidden={section === null}
            style={NO_DRAG_REGION_STYLE}
            // The buttons of the window stand before it, and Help after it. A long name gets cut before Help has to go below.
            className="relative ml-[68px] inline-flex max-w-fit min-w-0 grow basis-32 items-center rounded-lg bg-muted min-[520px]:hidden"
          >
            <CurrentIcon
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 size-4"
            />
            <select
              aria-label="Current settings section"
              className="min-h-9 w-full min-w-0 cursor-pointer appearance-none rounded-lg bg-transparent pr-8 pl-9 text-sm font-medium text-ellipsis focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
              value={current}
              onChange={(event) => {
                const next = SECTIONS[event.currentTarget.selectedIndex]
                if (next) select(next.name)
              }}
            >
              {SECTIONS.map(({ name }) => (
                <option key={name} value={name}>
                  {unsaved.includes(name) ? `${name} (not saved)` : name}
                </option>
              ))}
            </select>
            <ChevronsUpDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 size-3.5"
            />
          </label>
          <div
            className="relative max-[519px]:order-1 max-[519px]:basis-full min-[520px]:mb-1"
            style={NO_DRAG_REGION_STYLE}
          >
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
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
                const first = found?.[0]
                if (event.key === 'Enter' && first) {
                  // The same press would go on to the control that gets the focus.
                  event.preventDefault()
                  open(first)
                }
              }}
              className="block h-8 w-full rounded-md border border-control-border bg-background pr-2 pl-8 text-sm font-normal outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
            />
          </div>
          {found && (
            <div
              className="flex flex-col gap-0.5 max-[519px]:order-1 max-[519px]:max-h-[60dvh] max-[519px]:basis-full max-[519px]:overflow-y-auto"
              style={NO_DRAG_REGION_STYLE}
            >
              <p
                role="status"
                className={
                  found.length > 0
                    ? 'sr-only'
                    : 'px-2.5 pt-1 type-small font-normal'
                }
              >
                {found.length === 0
                  ? `No setting fits “${query.trim()}”.`
                  : `${found.length} ${found.length === 1 ? 'setting' : 'settings'} found`}
              </p>
              {found.length === 0 && (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto justify-start px-2.5 py-1 font-normal underline"
                  onClick={() => openHelp(null)}
                >
                  Look in the help
                </Button>
              )}
              {found.map((setting, index) => (
                <Button
                  key={setting.id}
                  data-entry
                  variant="ghost"
                  tabIndex={index === 0 ? 0 : -1}
                  className="h-auto shrink-0 flex-col items-start gap-0 px-2.5 py-1.5 text-left font-normal whitespace-normal"
                  onClick={() => open(setting)}
                >
                  {setting.name}
                  {setting.section !== setting.name && (
                    <span className="text-xs text-muted-foreground">
                      {setting.section}
                    </span>
                  )}
                </Button>
              ))}
            </div>
          )}
          {!found &&
            SECTIONS.map(({ name }) => {
              const SectionIcon = SECTION_ICONS[name]
              return (
                <Button
                  key={name}
                  data-entry
                  variant="ghost"
                  aria-current={name === current ? 'page' : undefined}
                  tabIndex={name === current ? 0 : -1}
                  className="h-8 justify-start gap-2 px-2.5 font-normal aria-[current=page]:bg-foreground/10! aria-[current=page]:font-semibold max-[519px]:hidden pointer-coarse:h-11"
                  style={NO_DRAG_REGION_STYLE}
                  onClick={() => select(name)}
                >
                  <SectionIcon aria-hidden="true" />
                  {name}
                  {unsaved.includes(name) && (
                    <span className="-mr-1 ml-auto text-[11px] font-normal text-muted-foreground">
                      Not saved
                    </span>
                  )}
                </Button>
              )
            })}
          <Button
            variant="ghost"
            // In a narrow window it stands beside the menu, above the search.
            className="h-8 shrink-0 justify-start gap-1.5 px-2.5 font-normal text-muted-foreground max-[519px]:ml-auto min-[520px]:mt-auto pointer-coarse:h-11"
            style={NO_DRAG_REGION_STYLE}
            title="Opens in your browser"
            onClick={() => openHelp(null)}
          >
            Help
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </Button>
        </nav>
        {cover && <div className="min-w-0">{cover}</div>}
        <div
          hidden={section === null}
          className="mx-auto w-full max-w-2xl px-4 pt-5 pb-10 min-[520px]:px-6"
        >
          {children}
        </div>
      </div>
    </CurrentSection>
  )
}
