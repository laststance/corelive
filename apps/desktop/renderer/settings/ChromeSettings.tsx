import { Button } from '@corelive/live-editor/ui/button'
import { ChevronDown } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { CopyText } from './agents/CopyText'
import { NativeSwitchRow } from './NativeSwitchRow'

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
    <li className="flex items-baseline gap-2">
      <span aria-hidden="true" className="text-muted-foreground tabular-nums">
        {number}.
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  )
}

/**
 * The Chrome extension in Settings ▸ Connections: the switch, and the steps that add it to Chrome.
 *
 * The button of the extension adds the page somebody reads to the finished lines.
 * {@link ElectronSettingsPage} renders it.
 * @param canConnect - False outside the Applications folder, where Chrome does not find CoreLive.
 * @example <ChromeSettings canConnect />
 */
export function ChromeSettings({ canConnect }: { canConnect: boolean }) {
  const [isFolderMissing, setIsFolderMissing] = useState(false)
  const [isChromeOn, setIsChromeOn] = useState(false)
  const [areStepsOpen, setAreStepsOpen] = useState(false)
  const showExtensionFolder = async (): Promise<void> => {
    const isShown = await window.settingsAPI?.settings
      .showChromeExtensionFolder()
      .catch(() => false)
    setIsFolderMissing(isShown === false)
  }

  return (
    <>
      {/* The Chrome Web Store asks that a person learns this before they turn the switch on. */}
      <p className="type-small leading-5 text-pretty text-muted-foreground">
        A button in Chrome adds the page that you read to your finished lines.
        AI agents that you connect to CoreLive can read these lines.
      </p>
      {/* Outside Applications it only stays to turn it off. */}
      <NativeSwitchRow
        id="chrome-extension"
        label="Chrome extension"
        description="Lets the button in Chrome reach CoreLive. While this is off, CoreLive takes nothing from Chrome."
        defaultValue={false}
        load={loadChromeExtension}
        save={async (isOn) => {
          const isSaved = await saveChromeExtension(isOn)
          // What is left to do has to be seen.
          if (isSaved && isOn) setAreStepsOpen(true)
          return isSaved
        }}
        canTurnOn={canConnect}
        onConfirmed={setIsChromeOn}
      />
      {!canConnect ? (
        <p className="type-small leading-5">
          Chrome finds CoreLive only in your Applications folder. Move it there
          in Settings ▸ General first.
        </p>
      ) : (
        // Needed once, so it is closed.
        <details
          className="group/steps"
          open={areStepsOpen}
          onToggle={(event) => setAreStepsOpen(event.currentTarget.open)}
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
                  Could not open the folder. Install CoreLive again from its
                  download page.
                </p>
              )}
            </Step>
            <Step number={2}>
              <p className="mb-2">
                In Chrome, open this page, turn on Developer mode, and drop the
                folder there. This window waits for you.
              </p>
              <CopyText label="Copy the address">chrome://extensions</CopyText>
            </Step>
            <Step number={3}>
              {isChromeOn
                ? 'The switch above is on, so press the CoreLive button in the toolbar of Chrome.'
                : 'Turn on the switch above.'}
            </Step>
          </ol>
        </details>
      )}
    </>
  )
}
