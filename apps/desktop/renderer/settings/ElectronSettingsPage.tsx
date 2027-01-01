import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { ThemeSelector } from '@corelive/live-editor/ui/ThemeSelector'
import { ChevronDown } from 'lucide-react'
import { useRef, useState, useTransition, type ReactNode } from 'react'

import { MoveForSettings, useAppPlace } from '../MoveToApplications'

import { AccountSection } from './account/AccountSection'
import { SyncDetailsPage } from './account/SyncDetailsPage'
import { AgentsSection } from './agents/AgentsSection'
import { CopyText } from './agents/CopyText'
import { AppUpdateSettings } from './AppUpdateSettings'
import { CompactHeaderSetting } from './CompactHeaderSetting'
import { DailyLinesSetting } from './DailyLinesSetting'
import {
  EditorTextSettings,
  FinishedLineSettings,
} from './LiveEditorAppearance'
import { LiveEditorSettings } from './LiveEditorSettings'
import { LiveEditorStatusSetting } from './LiveEditorStatusSetting'
import { NativeSwitchRow } from './NativeSwitchRow'
import { OfflineCategoryManagement } from './OfflineCategoryManagement'
import {
  LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING,
  LIVE_EDITOR_PIN_SETTING,
  PanelToggle,
  VISIBLE_ON_ALL_WORKSPACES_SETTING,
} from './PanelToggle'
import { SettingRow, SettingsGroup } from './SettingRow'
import {
  findSection,
  SettingsNavigation,
  type SettingsSectionName,
} from './SettingsNavigation'
import { useSettings } from './SettingsProvider'
import { SettingsSection } from './SettingsSection'
import { ShortcutOpeningSoundSetting } from './ShortcutOpeningSoundSetting'
import { TodayEmberSetting } from './TodayEmberSetting'
import { useThemePersistence } from './useThemePersistence'

/**
 * Reads whether the Dock shows CoreLive; config.json keeps the opposite, "hideAppIcon" (#112).
 * @returns Whether the Dock icon is shown.
 */
const loadShowInDock = async (): Promise<boolean> =>
  (await window.settingsAPI?.config.get('behavior.hideAppIcon', false)) !== true

/** Applies and persists "show in Dock" through main. */
const saveShowInDock = async (show: boolean): Promise<boolean> =>
  (await window.settingsAPI?.settings.setHideAppIcon(!show)) ?? false

/**
 * Reads the confirmed "show in menu bar" value; the key defaults to visible (#216 D5).
 * @returns Whether the tray icon is shown.
 */
const loadShowInMenuBar = async (): Promise<boolean> =>
  (await window.settingsAPI?.config.get('behavior.showInMenuBar', true)) !==
  false

/** Applies and persists "show in menu bar" through main. */
const saveShowInMenuBar = async (show: boolean): Promise<boolean> =>
  (await window.settingsAPI?.settings.setShowInMenuBar(show)) ?? false

/** Reads the macOS login item, the single source of truth for start at login. */
const loadStartAtLogin = async (): Promise<boolean> =>
  (await window.settingsAPI?.settings.getLoginItemSettings())?.openAtLogin ===
  true

/** Applies "start at login" to the macOS login item. */
const saveStartAtLogin = async (enabled: boolean): Promise<boolean> =>
  (await window.settingsAPI?.settings.setStartAtLogin(enabled)) ?? false

/** Reads whether Chrome's file for CoreLive exists, the single source of truth for this switch. */
const loadChromeExtension = async (): Promise<boolean> =>
  (await window.settingsAPI?.settings.getChromeExtension()) ?? false

/** Writes or deletes Chrome's file for CoreLive through main. */
const saveChromeExtension = async (enabled: boolean): Promise<boolean> =>
  (await window.settingsAPI?.settings.setChromeExtension(enabled)) ?? false

/** The switch that lets the extension reach CoreLive. Outside Applications it only stays to turn it off.
 * @example <ChromeSwitch canTurnOn onConfirmed={setIsChromeOn} onTurnedOn={openSteps} />
 */
function ChromeSwitch({
  canTurnOn,
  onConfirmed,
  onTurnedOn,
}: {
  canTurnOn: boolean
  onConfirmed: (isOn: boolean) => void
  /** Somebody turned it on just now, so what is left to do has to be seen. */
  onTurnedOn: () => void
}) {
  return (
    <NativeSwitchRow
      id="chrome-extension"
      label="Chrome extension"
      description="Lets the button in Chrome reach CoreLive. While this is off, CoreLive takes nothing from Chrome."
      defaultValue={false}
      load={loadChromeExtension}
      save={async (isOn) => {
        const isSaved = await saveChromeExtension(isOn)
        if (isSaved && isOn) onTurnedOn()
        return isSaved
      }}
      canTurnOn={canTurnOn}
      onConfirmed={onConfirmed}
    />
  )
}

/** One numbered step of setting up the Chrome extension.
 * @example <Step number={1}>Open the folder of the extension.</Step>
 */
function Step({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className="flex items-baseline gap-2">
      <span aria-hidden="true" className="text-muted-foreground tabular-nums">
        {number}.
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  )
}

/** Puts the window away; main shows the same page the next time.
 * @example if (event.key === 'Escape') closeSettings()
 */
const closeSettings = (): void =>
  void window.settingsAPI?.settings.close().catch(() => undefined)

/**
 * The bundled Settings window's page (#216 D5, DA1).
 *
 * Opens with Application so Dock, menu bar and startup preferences are immediately visible.
 * The window hides when another app is clicked, so the open section and its
 * place stay for the next time. It stays beside LiveEditor, where most settings are seen. Opening Sync details keeps the sections mounted so Back can restore
 * focus without reloading preferences. Controls use the local preload bridge.
 * Mounted inside {@link SettingsProvider} by the bundled Settings entry point.
 *
 * @returns The single-column Settings page.
 * @example
 * <SettingsProvider api={api}><ElectronSettingsPage /></SettingsProvider>
 */
export const ElectronSettingsPage = function ElectronSettingsPage() {
  const { api, saveFailed } = useSettings()
  const themePersistence = useThemePersistence()
  const place = useAppPlace(api.place)
  const needsMove = place?.needsMove === true
  const [isResettingPopoverSize, startResetSizeTransition] = useTransition()
  const [view, setView] = useState<SettingsSectionName | 'sync-details'>(
    'Application',
  )
  /** Counts what the menus asked for. A new look for updates starts without the error of an old one. */
  const [visit, setVisit] = useState(0)
  const accountHeadingRef = useRef<HTMLHeadingElement>(null)
  const [isInDock, setIsInDock] = useState(true)
  const [hidesOnAppSwitch, setHidesOnAppSwitch] = useState(false)
  const [isInMenuBar, setIsInMenuBar] = useState(true)
  const [sizeAnswer, setSizeAnswer] = useState<string | null>(null)
  const [isFolderMissing, setIsFolderMissing] = useState(false)
  const [isChromeOn, setIsChromeOn] = useState(false)
  const [areStepsOpen, setAreStepsOpen] = useState(false)
  const [isDailyLinesChanged, setIsDailyLinesChanged] = useState(false)

  useCycleEffect(
    () =>
      api.onHidden(() =>
        // Someone who comes back later wants the settings, not the details of one sync.
        setView((current) =>
          current === 'sync-details' ? 'Account' : current,
        ),
      ),
    [api],
  )

  // The menus lead to one section, also while this window shows another one.
  useCycleEffect(
    () =>
      api.onOpenSection((name) => {
        const wanted = findSection(name)
        if (!wanted) return
        setView(wanted)
        setVisit((count) => count + 1)
        window.scrollTo(0, 0)
      }),
    [api],
  )

  // A window that was closed starts where the last one was, for example at an agent that was just connected.
  useCycleEffect(() => {
    void window.settingsAPI?.settings
      .lastSection(null)
      .then((name) => {
        const last = findSection(name)
        if (last)
          setView((current) => (current === 'Application' ? last : current))
      })
      .catch(() => undefined)
  }, [])
  const openSection = (name: SettingsSectionName): void => {
    setView(name)
    void window.settingsAPI?.settings.lastSection(name).catch(() => undefined)
  }

  /** Escape puts the window away, unless a dialog, a field or a page over the sections has taken it. */
  useCycleEffect(() => {
    const leave = (event: KeyboardEvent): void => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.isComposing
      )
        closeSettings()
    }
    window.addEventListener('keydown', leave)
    return (): void => window.removeEventListener('keydown', leave)
  }, [])

  /** Back restores the Account heading unless an account action already restored focus. */
  const showSettings = (): void => {
    setView('Account')
    requestAnimationFrame(() => {
      // Removing the Back button leaves focus on the body until another control takes it.
      if (document.activeElement === document.body)
        accountHeadingRef.current?.focus()
    })
  }

  /** Gives the window its first size again, through main. */
  const handleResetPopoverSize = (): void => {
    startResetSizeTransition(async () => {
      const isReset = await window.settingsAPI?.settings
        .resetPopoverSize()
        .catch(() => false)
      setSizeAnswer(
        isReset === false
          ? 'Could not change the size. Please try again.'
          : 'This window has its default size.',
      )
    })
  }
  const showExtensionFolder = async (): Promise<void> => {
    const isShown = await window.settingsAPI?.settings
      .showChromeExtensionFolder()
      .catch(() => false)
    setIsFolderMissing(isShown === false)
  }

  // The Spaces toggle only applies on macOS.
  const isMac = window.settingsAPI?.platform === 'darwin'

  return (
    <>
      <SettingsNavigation
        cover={
          view === 'sync-details' && <SyncDetailsPage onBack={showSettings} />
        }
        section={view === 'sync-details' ? null : view}
        onSelect={openSection}
        unsaved={isDailyLinesChanged ? 'Daily lines' : null}
      >
        <LiveEditorSettings>
          {({ opacity, shortcuts, config, hasShortcut }) => (
            <>
              <SettingsSection
                label="Application"
                about="How CoreLive starts, and where you see its icon."
              >
                <SettingsGroup title="Icons and start">
                  <NativeSwitchRow
                    id="show-in-dock"
                    label="Show in Dock"
                    description="Keeps the icon of CoreLive in the Dock."
                    defaultValue
                    load={loadShowInDock}
                    save={saveShowInDock}
                    onConfirmed={setIsInDock}
                  />
                  <NativeSwitchRow
                    id="show-in-menu-bar"
                    label="Show in menu bar"
                    description="Puts an icon at the top of the screen."
                    defaultValue
                    load={loadShowInMenuBar}
                    save={saveShowInMenuBar}
                    onConfirmed={setIsInMenuBar}
                  />
                  <NativeSwitchRow
                    id="start-at-login"
                    label="Start at login"
                    description="Opens CoreLive when you log in to this Mac."
                    defaultValue={false}
                    load={loadStartAtLogin}
                    save={saveStartAtLogin}
                    canTurnOn={!needsMove}
                  />
                  {/* At the end, so that no row moves under the pointer. */}
                  {!isInDock && !isInMenuBar && (
                    <p role="status" className="type-small leading-5">
                      {hasShortcut
                        ? 'CoreLive has no icon on the screen now. Use its shortcut, or open CoreLive from the Applications folder.'
                        : 'CoreLive has no icon and no shortcut now. Open it from the Applications folder.'}
                    </p>
                  )}
                </SettingsGroup>
                {needsMove && (
                  <SettingsGroup title="Applications folder">
                    <MoveForSettings api={api.place} place={place} />
                  </SettingsGroup>
                )}
              </SettingsSection>

              <SettingsSection
                label="Appearance"
                about="The colors of LiveEditor, of Your year and of this window."
              >
                <ThemeSelector
                  persistence={themePersistence}
                  device="this Mac"
                  modeHint="System changes with your Mac, for example at sunset."
                  paletteHint="The strip in each picture has the colors of your days in Your year."
                />
              </SettingsSection>

              <SettingsSection
                label="Shortcuts & sound"
                about="Keys that bring CoreLive to the front from any app."
              >
                <SettingsGroup title="Show and hide LiveEditor">
                  {shortcuts}
                  {!hasShortcut && (
                    <p role="status" className="type-small leading-5">
                      No shortcut is set. Open LiveEditor from{' '}
                      {isInDock
                        ? 'the Dock'
                        : isInMenuBar
                          ? 'its icon in the menu bar'
                          : 'the Applications folder'}
                      .
                    </p>
                  )}
                </SettingsGroup>
                <SettingsGroup title="Sound">
                  <ShortcutOpeningSoundSetting />
                </SettingsGroup>
              </SettingsSection>

              <SettingsSection
                label="LiveEditor"
                about="LiveEditor is the window that you write in."
              >
                <SettingsGroup title="Text">
                  <EditorTextSettings />
                </SettingsGroup>
                <SettingsGroup title="Window">
                  {opacity}
                  <PanelToggle
                    setting={VISIBLE_ON_ALL_WORKSPACES_SETTING}
                    label="Show on all desktops"
                    description="LiveEditor stays in sight when you go to another desktop or a fullscreen app."
                    disabled={!isMac}
                    note={
                      !isMac && (
                        <p className="type-small leading-5 text-muted-foreground">
                          This option only applies on macOS.
                        </p>
                      )
                    }
                  />
                  <PanelToggle
                    setting={LIVE_EDITOR_PIN_SETTING}
                    label="Keep on top"
                    description={
                      hidesOnAppSwitch
                        ? 'Turn off “Hide when switching apps” to use it. A window that goes away cannot stay on top.'
                        : 'LiveEditor stays above your other windows.'
                    }
                    disabled={hidesOnAppSwitch}
                  />
                  <PanelToggle
                    setting={LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING}
                    label="Hide when switching apps"
                    onValue={setHidesOnAppSwitch}
                    description={
                      hasShortcut
                        ? 'LiveEditor goes away when you click another app. Your writing is saved, and its shortcut brings it back.'
                        : 'LiveEditor goes away when you click another app. Your writing is saved. No shortcut is set, so its icon has to bring it back.'
                    }
                  />
                </SettingsGroup>
                <SettingsGroup title="Around the note">
                  <CompactHeaderSetting />
                  <LiveEditorStatusSetting />
                  <TodayEmberSetting />
                </SettingsGroup>
              </SettingsSection>
              <SettingsSection
                label="Finished lines"
                about="⌘ return finishes the line that you wrote. Here you choose what happens to it then."
              >
                <FinishedLineSettings />
              </SettingsSection>
              <SettingsSection
                label="Daily lines"
                about="Things that you do every day, written into a note for you."
              >
                <DailyLinesSetting onChanged={setIsDailyLinesChanged} />
              </SettingsSection>

              <SettingsSection
                label="Categories"
                about="Each category has a note of its own, such as one for work and one for home."
              >
                <OfflineCategoryManagement />
              </SettingsSection>

              <AgentsSection />

              <SettingsSection
                label="Chrome"
                about="A button in Chrome adds the page that you read to your finished lines."
              >
                <ChromeSwitch
                  canTurnOn={!needsMove}
                  onConfirmed={setIsChromeOn}
                  onTurnedOn={() => setAreStepsOpen(true)}
                />
                {needsMove ? (
                  <p className="type-small leading-5">
                    Chrome finds CoreLive only in your Applications folder. Move
                    it there in Settings ▸ Application first.
                  </p>
                ) : (
                  // Needed once, so it is closed.
                  <details
                    className="group/steps"
                    open={areStepsOpen}
                    onToggle={(event) =>
                      setAreStepsOpen(event.currentTarget.open)
                    }
                  >
                    <summary className="-mx-2 flex w-fit cursor-pointer list-none items-center gap-2 rounded px-2 py-1 type-small font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                      How to add it to Chrome
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 text-muted-foreground group-open/steps:rotate-180"
                      />
                    </summary>
                    <ol className="space-y-4 pt-3">
                      <Step number={1}>
                        <div className="settings-action-row flex items-center justify-between gap-4">
                          <span>Open the folder of the extension.</span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void showExtensionFolder()}
                          >
                            Show extension folder
                          </Button>
                        </div>
                        {isFolderMissing && (
                          <p role="alert" className="text-xs text-destructive">
                            Could not open the folder. Install CoreLive again
                            from its download page.
                          </p>
                        )}
                      </Step>
                      <Step number={2}>
                        <p className="mb-2">
                          In Chrome, open this page, turn on Developer mode, and
                          drop the folder there. This window waits for you.
                        </p>
                        <CopyText label="Copy the address">
                          chrome://extensions
                        </CopyText>
                      </Step>
                      <Step number={3}>
                        {isChromeOn
                          ? 'The switch above is on, so press the CoreLive button in the toolbar of Chrome.'
                          : 'Turn on the switch above.'}
                      </Step>
                    </ol>
                  </details>
                )}
              </SettingsSection>

              <SettingsSection
                label="Updates"
                about="CoreLive looks for new versions, and asks before it downloads one."
              >
                <AppUpdateSettings key={visit} />
              </SettingsSection>

              <SettingsSection
                label="Advanced"
                about="Most people never need these."
              >
                <SettingRow
                  id="settings-window-size"
                  label="Size of this window"
                  description={
                    sizeAnswer ? (
                      <span role="status">{sizeAnswer}</span>
                    ) : (
                      'Drag an edge to change it.'
                    )
                  }
                >
                  <Button
                    id="settings-window-size"
                    variant="outline"
                    size="sm"
                    aria-label="Reset size"
                    aria-describedby="settings-window-size-description"
                    disabled={isResettingPopoverSize}
                    onClick={handleResetPopoverSize}
                  >
                    Reset size
                  </Button>
                </SettingRow>
                {config}
              </SettingsSection>

              <AccountSection
                headingRef={accountHeadingRef}
                onOpenSyncDetails={() => setView('sync-details')}
              />
              <SettingsSection
                label="Help"
                about="Answers for each window, setting and key of CoreLive."
              >
                <SettingRow
                  id="documentation"
                  label="Documentation"
                  description="Opens in your browser."
                >
                  <Button
                    id="documentation"
                    variant="outline"
                    size="sm"
                    aria-label="Open documentation"
                    aria-describedby="documentation-description"
                    onClick={() =>
                      void window.settingsAPI?.settings.openDocumentation()
                    }
                  >
                    Open
                  </Button>
                </SettingRow>
              </SettingsSection>
              {/* It stays at the edge of the window, because the changed control can be anywhere above. */}
              {saveFailed && (
                <p
                  role="alert"
                  className="sticky bottom-0 -mx-4 mt-6 border-t border-border bg-background px-4 py-3 text-sm text-destructive min-[520px]:-mx-6 min-[520px]:px-6"
                >
                  Your settings could not be saved on this Mac. Your last saved
                  choices are kept. Please try again.
                </p>
              )}
            </>
          )}
        </LiveEditorSettings>
      </SettingsNavigation>
    </>
  )
}
