import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { useRef, useState, useTransition } from 'react'

import { MoveForSettings, useAppPlace } from '../MoveToApplications'

import { AccountSection } from './account/AccountSection'
import { SyncDetailsPage } from './account/SyncDetailsPage'
import { AgentsSettings } from './agents/AgentsSettings'
import { AppUpdateSettings } from './AppUpdateSettings'
import { ChromeSettings } from './ChromeSettings'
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
  findPlace,
  showSetting,
  type SettingsSectionName,
} from './settingsIndex'
import { SettingsNavigation } from './SettingsNavigation'
import { useSettings } from './SettingsProvider'
import { SettingsSection } from './SettingsSection'
import { ShortcutOpeningSoundSetting } from './ShortcutOpeningSoundSetting'
import { ThemeSettings } from './ThemeSettings'
import { TodayEmberSetting } from './TodayEmberSetting'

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

/** Puts the window away; main shows the same page the next time.
 * @example if (event.key === 'Escape') closeSettings()
 */
const closeSettings = (): void =>
  void window.settingsAPI?.settings.close().catch(() => undefined)

/**
 * The bundled Settings window's page (#216 D5, DA1).
 *
 * Opens with General so Dock, menu bar and startup preferences are immediately visible.
 * Closing only hides the window, so the open section and its place stay for the next time.
 * Opening Sync details keeps the sections mounted so Back can restore focus without reloading preferences. Controls use the local preload bridge.
 * Mounted inside {@link SettingsProvider} by the bundled Settings entry point.
 *
 * @returns The single-column Settings page.
 * @example
 * <SettingsProvider api={api}><ElectronSettingsPage /></SettingsProvider>
 */
export const ElectronSettingsPage = function ElectronSettingsPage() {
  const { api, saveFailed } = useSettings()
  const place = useAppPlace(api.place)
  const needsMove = place?.needsMove === true
  const [isResettingPopoverSize, startResetSizeTransition] = useTransition()
  const [view, setView] = useState<SettingsSectionName | 'sync-details'>(
    'General',
  )
  /** Counts what the menus asked for. A new look for updates starts without the error of an old one. */
  const [visit, setVisit] = useState(0)
  const accountHeadingRef = useRef<HTMLHeadingElement>(null)
  const [isInDock, setIsInDock] = useState(true)
  const [hidesOnAppSwitch, setHidesOnAppSwitch] = useState(false)
  const [isInMenuBar, setIsInMenuBar] = useState(true)
  const [sizeAnswer, setSizeAnswer] = useState<string | null>(null)
  const [isDailyLinesChanged, setIsDailyLinesChanged] = useState(false)
  const [isCategoryChanged, setIsCategoryChanged] = useState(false)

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

  // The menus lead to one place, also while this window shows another one.
  useCycleEffect(
    () =>
      api.onOpenSection((name) => {
        const place = findPlace(name)
        if (!place) return
        setView(place.section)
        setVisit((count) => count + 1)
        window.scrollTo(0, 0)
        if (place.setting) showSetting(place.setting)
      }),
    [api],
  )

  // A window that was closed starts where the last one was, for example at an agent that was just connected.
  useCycleEffect(() => {
    void window.settingsAPI?.settings
      .lastSection(null)
      .then((name) => {
        const last = findPlace(name)
        if (!last) return
        setView((current) => (current === 'General' ? last.section : current))
        if (last.setting) showSetting(last.setting)
      })
      .catch(() => undefined)
  }, [])
  const openSection = (name: SettingsSectionName): void => {
    setView(name)
    void window.settingsAPI?.settings.lastSection(name).catch(() => undefined)
  }

  /** A press on the name of a control gives it the focus where it stands. The browser would scroll to one near an edge. */
  useCycleEffect(() => {
    const press = (event: MouseEvent): void => {
      if (!(event.target instanceof Element) || event.defaultPrevented) return
      const control = event.target.closest('label')?.control
      // A press on the control itself already leaves the page where it is.
      if (!control || control.contains(event.target)) return
      event.preventDefault()
      control.focus({ preventScroll: true })
      control.click()
    }
    window.addEventListener('click', press)
    return (): void => window.removeEventListener('click', press)
  }, [])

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
        unsaved={[
          ...(isDailyLinesChanged ? (['Daily lines'] as const) : []),
          ...(isCategoryChanged ? (['Categories'] as const) : []),
        ]}
      >
        <LiveEditorSettings>
          {({ opacity, shortcuts, config, hasShortcut }) => (
            <>
              <SettingsSection
                label="General"
                about="How CoreLive starts, where you see its icon, and new versions."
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
                  <SettingsGroup
                    title="Applications folder"
                    setting="applications-folder"
                  >
                    <MoveForSettings api={api.place} place={place} />
                  </SettingsGroup>
                )}
                <SettingsGroup title="Updates" setting="updates">
                  <AppUpdateSettings key={visit} />
                </SettingsGroup>
                <SettingsGroup title="This window">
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
                </SettingsGroup>
              </SettingsSection>

              <SettingsSection
                label="Appearance"
                about="How CoreLive looks on this Mac."
              >
                <ThemeSettings />
                <EditorTextSettings />
                {opacity}
              </SettingsSection>

              <SettingsSection
                label="LiveEditor"
                about="LiveEditor is the window that you write in."
              >
                <SettingsGroup title="Window">
                  <PanelToggle
                    id="show-on-all-desktops"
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
                    id="keep-on-top"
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
                    id="hide-when-switching-apps"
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
                <SettingsGroup title="When a line is finished">
                  <FinishedLineSettings />
                </SettingsGroup>
              </SettingsSection>
              <SettingsSection
                label="Shortcuts & sound"
                about="Keys that bring CoreLive to the front from any app."
              >
                <SettingsGroup title="Show and hide LiveEditor">
                  {shortcuts}
                  {!hasShortcut && (
                    <p role="status" className="type-small leading-5">
                      No shortcut is set.{' '}
                      {isInDock
                        ? 'Open LiveEditor from the Dock.'
                        : isInMenuBar
                          ? 'Open LiveEditor from its icon in the menu bar.'
                          : // LiveEditor is a window, and that folder has only apps.
                            'Open CoreLive from the Applications folder.'}
                    </p>
                  )}
                </SettingsGroup>
                <SettingsGroup title="Sound">
                  <ShortcutOpeningSoundSetting />
                </SettingsGroup>
              </SettingsSection>

              <SettingsSection
                label="Daily lines"
                setting="daily-lines"
                about="Things that you do every day, written into a note for you."
              >
                <DailyLinesSetting onChanged={setIsDailyLinesChanged} />
              </SettingsSection>

              <SettingsSection
                label="Categories"
                setting="categories"
                about="Each category has a note of its own, such as one for work and one for home."
              >
                <OfflineCategoryManagement onChanged={setIsCategoryChanged} />
              </SettingsSection>

              <SettingsSection
                label="Connections"
                about="AI agents and Chrome work with CoreLive only when you allow it here."
              >
                <AgentsSettings />
                <SettingsGroup
                  title="Chrome"
                  // The switch is not there then, and the sentence says why.
                  setting={needsMove ? 'chrome-extension' : undefined}
                >
                  <ChromeSettings canConnect={!needsMove} />
                </SettingsGroup>
              </SettingsSection>

              <AccountSection
                headingRef={accountHeadingRef}
                onOpenSyncDetails={() => setView('sync-details')}
              />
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
