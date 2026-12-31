import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { Label } from '@corelive/live-editor/ui/label'
import { ThemeSelector } from '@corelive/live-editor/ui/ThemeSelector'
import { useRef, useState, useTransition } from 'react'

import { InApplicationsFolder } from '../MoveToApplications'

import { AccountSection } from './account/AccountSection'
import { SyncDetailsPage } from './account/SyncDetailsPage'
import { AgentsSection } from './agents/AgentsSection'
import { AppUpdateSettings } from './AppUpdateSettings'
import { DailyLinesSetting } from './DailyLinesSetting'
import { LiveEditorAppearance } from './LiveEditorAppearance'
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

/**
 * The bundled Settings window's page (#216 D5, DA1).
 *
 * Opens with Application so Dock, menu bar and startup preferences are immediately visible.
 * Account is last. Opening Sync details keeps the sections mounted so Back can restore focus
 * without reloading preferences. Controls use the local preload bridge.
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

  useCycleEffect(
    () =>
      api.onHidden(() => {
        setView('Application')
        window.scrollTo(0, 0)
      }),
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

  /** Resets the Settings popover to 360×380 via IPC. */
  const handleResetPopoverSize = (): void => {
    startResetSizeTransition(async () => {
      await window.settingsAPI?.settings.resetPopoverSize()
    })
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
                <NativeSwitchRow
                  id="hide-app-icon"
                  label="Hide App Icon"
                  description="Hide the CoreLive icon from the Dock"
                  defaultValue={false}
                  load={loadHideAppIcon}
                  save={saveHideAppIcon}
                />
                <NativeSwitchRow
                  id="show-in-menu-bar"
                  label="Show in Menu Bar"
                  description="Display CoreLive in the system menu bar"
                  defaultValue
                  load={loadShowInMenuBar}
                  save={saveShowInMenuBar}
                />
                <InApplicationsFolder api={api.place}>
                  <NativeSwitchRow
                    id="start-at-login"
                    label="Start at Login"
                    description="Automatically launch CoreLive when you log in"
                    defaultValue={false}
                    load={loadStartAtLogin}
                    save={saveStartAtLogin}
                  />
                  <NativeSwitchRow
                    id="chrome-extension"
                    label="Chrome extension"
                    description="Let the CoreLive extension add the page you read to your finished tasks"
                    defaultValue={false}
                    load={loadChromeExtension}
                    save={saveChromeExtension}
                  />
                  <div className="settings-action-row flex items-center justify-between gap-4">
                    <p className="type-small min-w-0 leading-5 text-muted-foreground">
                      Drop the folder on the Extensions page in Chrome, with
                      Developer mode on.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void window.settingsAPI?.settings.showChromeExtensionFolder()
                      }
                    >
                      Show Extension Folder
                    </Button>
                  </div>
                </InApplicationsFolder>
                <PanelToggle
                  setting={VISIBLE_ON_ALL_WORKSPACES_SETTING}
                  label="Show on all desktops"
                  description="Keep LiveEditor visible while switching Spaces, including fullscreen Spaces."
                  disabled={!isMac}
                  note={
                    !isMac && (
                      <p className="type-small leading-5 text-muted-foreground">
                        This option only applies on macOS.
                      </p>
                    )
                  }
                />
                <div className="settings-action-row flex items-center justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <Label className="settings-label">Window size</Label>
                    <p className="type-small leading-5 text-muted-foreground">
                      Drag the window edge to resize. Default: 360×380.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isResettingPopoverSize}
                    onClick={handleResetPopoverSize}
                  >
                    Restore default size
                  </Button>
                </div>
                {config}
              </SettingsSection>

              <SettingsSection label="LiveEditor">
                <LiveEditorStatusSetting />
                <TodayEmberSetting />
                <LiveEditorAppearance />
                {opacity}
                <PanelToggle
                  setting={LIVE_EDITOR_PIN_SETTING}
                  label="Keep on top"
                  description="Pin LiveEditor above your other windows so it stays visible."
                />
                <PanelToggle
                  setting={LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING}
                  label="Hide when switching apps"
                  description="Put LiveEditor away when you click another app. It is back when you return, with your writing saved."
                />
                <DailyLinesSetting />
              </SettingsSection>
              <SettingsSection label="Appearance">
                <ThemeSelector persistence={themePersistence} />
              </SettingsSection>
              <SettingsSection label="Shortcuts & Sound">
                {shortcuts}
                <ShortcutOpeningSoundSetting />
              </SettingsSection>

              <SettingsSection label="Categories">
                <OfflineCategoryManagement />
              </SettingsSection>

              <AgentsSection />

              <SettingsSection label="Updates">
                <AppUpdateSettings />
              </SettingsSection>

              <AccountSection
                headingRef={accountHeadingRef}
                onOpenSyncDetails={() => setView('sync-details')}
              />

              {/* Visible resize grip — pointer-events:none so native edge resize still works */}
              <div
                aria-hidden="true"
                className="pointer-events-none fixed bottom-1 right-1 h-4 w-4 opacity-40"
                style={{
                  backgroundImage:
                    'radial-gradient(circle, currentColor 1px, transparent 1px)',
                  backgroundSize: '3px 3px',
                }}
              />
            </>
          )}
        </LiveEditorSettings>
      </SettingsNavigation>
    </>
  )
}
