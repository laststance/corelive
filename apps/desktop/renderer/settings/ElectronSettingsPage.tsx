import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { ThemeSelector } from '@corelive/live-editor/ui/ThemeSelector'
import { useRef, useState, useTransition, type ReactNode } from 'react'

import { AccountSection } from './account/AccountSection'
import { SyncDetailsPage } from './account/SyncDetailsPage'
import { AppUpdateSettings } from './AppUpdateSettings'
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
  SettingsNavigation,
  type SettingsSectionName,
} from './SettingsNavigation'
import { useSettings } from './SettingsProvider'
import { SettingsSection } from './SettingsSection'
import { ShortcutOpeningSoundSetting } from './ShortcutOpeningSoundSetting'
import { TodayEmberSetting } from './TodayEmberSetting'
import { useThemePersistence } from './useThemePersistence'

/**
 * Reads the confirmed "hide app icon" value from config.json (#112).
 * @returns Whether the Dock icon is hidden.
 */
const loadHideAppIcon = async (): Promise<boolean> =>
  (await window.settingsAPI?.config.get('behavior.hideAppIcon', false)) === true

/** Applies and persists "hide app icon" through main. */
const saveHideAppIcon = async (hide: boolean): Promise<boolean> =>
  (await window.settingsAPI?.settings.setHideAppIcon(hide)) ?? false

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

/** One numbered step of setting up the Chrome extension.
 * @example <Step number={1}>Open the folder of the extension.</Step>
 */
function Step({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span aria-hidden="true" className="tabular-nums text-muted-foreground">
        {number}.
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  )
}

/**
 * The bundled Settings window's page (#216 D5, DA1).
 *
 * Opens with Application so Dock, menu bar and startup preferences are immediately visible.
 * Account is last. The window hides when another window is clicked, so the open section and its
 * place stay for the next time. Opening Sync details keeps the sections mounted so Back can restore
 * focus without reloading preferences. Controls use the local preload bridge.
 * Mounted inside {@link SettingsProvider} by the bundled Settings entry point.
 *
 * @returns The single-column Settings page.
 * @example
 * <SettingsProvider api={api}><ElectronSettingsPage /></SettingsProvider>
 */
export const ElectronSettingsPage = function ElectronSettingsPage() {
  const { api } = useSettings()
  const themePersistence = useThemePersistence()
  const [isResettingPopoverSize, startResetSizeTransition] = useTransition()
  const [view, setView] = useState<SettingsSectionName | 'sync-details'>(
    'Application',
  )
  const accountHeadingRef = useRef<HTMLHeadingElement>(null)
  const [isDockIconHidden, setIsDockIconHidden] = useState(false)
  const [isInMenuBar, setIsInMenuBar] = useState(true)
  const [sizeAnswer, setSizeAnswer] = useState<string | null>(null)
  const [isFolderMissing, setIsFolderMissing] = useState(false)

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

  /** Back restores the Account heading unless an account action already restored focus. */
  const showSettings = (): void => {
    setView('Account')
    requestAnimationFrame(() => {
      // Removing the Back button leaves focus on the body until another control takes it.
      if (document.activeElement === document.body)
        accountHeadingRef.current?.focus()
    })
  }

  /** Resets the Settings popover to 640×560 via IPC. */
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
      {view === 'sync-details' && <SyncDetailsPage onBack={showSettings} />}
      <SettingsNavigation
        section={view === 'sync-details' ? null : view}
        onSelect={setView}
      >
        <LiveEditorSettings>
          {({ opacity, shortcuts, config }) => (
            <>
              <SettingsSection label="Application">
                <SettingsGroup title="Icons and start">
                  <NativeSwitchRow
                    id="hide-app-icon"
                    label="Hide app icon"
                    description="Takes the icon out of the Dock."
                    defaultValue={false}
                    load={loadHideAppIcon}
                    save={saveHideAppIcon}
                    onConfirmed={setIsDockIconHidden}
                  />
                  <NativeSwitchRow
                    id="show-in-menu-bar"
                    label="Show in menu bar"
                    description="An icon at the top of the screen opens LiveEditor and Settings."
                    defaultValue
                    load={loadShowInMenuBar}
                    save={saveShowInMenuBar}
                    onConfirmed={setIsInMenuBar}
                  />
                  {isDockIconHidden && !isInMenuBar && (
                    <p role="status" className="type-small leading-5">
                      CoreLive has no icon on the screen now. Use its shortcut,
                      or open CoreLive from the Applications folder.
                    </p>
                  )}
                  <NativeSwitchRow
                    id="start-at-login"
                    label="Start at login"
                    description="Opens CoreLive when you log in to this Mac."
                    defaultValue={false}
                    load={loadStartAtLogin}
                    save={saveStartAtLogin}
                  />
                </SettingsGroup>
                <SettingsGroup title="Chrome extension">
                  <p className="type-small leading-5 text-muted-foreground">
                    Adds the page you read in Chrome to your finished lines.
                  </p>
                  <ol className="space-y-4">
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
                          Could not open the folder. Install CoreLive again from
                          its download page.
                        </p>
                      )}
                    </Step>
                    <Step number={2}>
                      In Chrome, open the page{' '}
                      <span className="select-all font-medium">
                        chrome://extensions
                      </span>
                      , turn on Developer mode, and drop the folder there. This
                      window waits for you.
                    </Step>
                    <Step number={3}>
                      <NativeSwitchRow
                        id="chrome-extension"
                        label="Chrome extension"
                        description="Turn it on here too. Until then, CoreLive takes nothing from Chrome."
                        defaultValue={false}
                        load={loadChromeExtension}
                        save={saveChromeExtension}
                      />
                    </Step>
                  </ol>
                </SettingsGroup>
                <SettingsGroup title="This Settings window">
                  <SettingRow
                    id="settings-window-size"
                    label="Size"
                    description={
                      sizeAnswer ? (
                        <span role="status">{sizeAnswer}</span>
                      ) : (
                        'Drag an edge of the window to change it.'
                      )
                    }
                  >
                    <Button
                      id="settings-window-size"
                      variant="outline"
                      size="sm"
                      aria-label="Restore default size"
                      aria-describedby="settings-window-size-description"
                      disabled={isResettingPopoverSize}
                      onClick={handleResetPopoverSize}
                    >
                      Restore default size
                    </Button>
                  </SettingRow>
                  {config}
                </SettingsGroup>
              </SettingsSection>

              <SettingsSection label="LiveEditor">
                <SettingsGroup title="Text">
                  <EditorTextSettings />
                </SettingsGroup>
                <SettingsGroup title="Finished lines">
                  <FinishedLineSettings />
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
                    description="LiveEditor stays above your other windows."
                  />
                  <PanelToggle
                    setting={LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING}
                    label="Hide when switching apps"
                    description="LiveEditor goes away when you click another app. Your writing is saved, and its shortcut brings it back."
                  />
                </SettingsGroup>
                <SettingsGroup title="Around the note">
                  <LiveEditorStatusSetting />
                  <TodayEmberSetting />
                </SettingsGroup>
              </SettingsSection>
              <SettingsSection label="Daily lines">
                <DailyLinesSetting />
              </SettingsSection>
              <SettingsSection label="Appearance">
                <ThemeSelector persistence={themePersistence} />
              </SettingsSection>
              <SettingsSection label="Shortcuts & Sound">
                <SettingsGroup title="Show and hide LiveEditor">
                  {shortcuts}
                </SettingsGroup>
                <SettingsGroup title="Sound">
                  <ShortcutOpeningSoundSetting />
                </SettingsGroup>
              </SettingsSection>

              <SettingsSection label="Categories">
                <OfflineCategoryManagement />
              </SettingsSection>

              <SettingsSection label="Updates">
                <AppUpdateSettings />
              </SettingsSection>

              <AccountSection
                headingRef={accountHeadingRef}
                onOpenSyncDetails={() => setView('sync-details')}
              />
            </>
          )}
        </LiveEditorSettings>
      </SettingsNavigation>
    </>
  )
}
