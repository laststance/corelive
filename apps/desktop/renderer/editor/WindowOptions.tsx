import { EDITOR_KEYS } from '@corelive/desktop-contract/editor-keys'
import {
  LIVE_EDITOR_OPACITY_MAX,
  LIVE_EDITOR_OPACITY_MIN,
  LIVE_EDITOR_OPACITY_STEP,
} from '@corelive/desktop-contract/live-editor-constants'
import { Button } from '@corelive/live-editor/ui/button'
import { Label } from '@corelive/live-editor/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@corelive/live-editor/ui/popover'
import { Slider } from '@corelive/live-editor/ui/slider'
import { Switch } from '@corelive/live-editor/ui/switch'
import { Ellipsis } from 'lucide-react'
import { Fragment, useId, useState } from 'react'

import { formatAcceleratorForDisplay } from '../formatAcceleratorForDisplay'
import { focusStart, useMenuFocus } from '../noteKeyboard'

import { finishKeys } from './isApplePlatform'

/** The window settings that LiveEditor can change by itself, from `useEditorWindowSettings`. */
interface EditorWindowSettings {
  opacity: number
  spacesTrackingEnabled: boolean
  isUpdatingSpacesTracking: boolean
  handleSpacesTrackingChange: (enabled: boolean) => void | Promise<void>
  handleOpacityValueChange: (values: number[]) => void
}

/**
 * The ⋯ button of LiveEditor: how this window looks, and the way to all other settings.
 *
 * Both controls are in Settings ▸ LiveEditor under the same names. They stand here too, because
 * their effect is only seen on this window. The first line needs neither, so they wait behind a button.
 * {@link SharedEditorSurface} shows it at the right end of the header.
 * @param windowSettings - The values that main confirmed, and their change handlers.
 * @param error - Why the last change did not hold; it stands under the controls.
 * @param shortcut - The accelerator that brings LiveEditor back, or an empty string.
 * @param onOpenSettings - Shows the Settings window; false when it did not open.
 * @param onOpenHelp - Shows the help in the browser; false when it did not open.
 * @example <WindowOptions windowSettings={windowSettings} error={null} shortcut="Alt+Space" onOpenSettings={openSettings} onOpenHelp={openHelp} />
 */
export function WindowOptions({
  windowSettings,
  error,
  shortcut,
  onOpenSettings,
  onOpenHelp,
}: {
  windowSettings: EditorWindowSettings
  error: string | null
  shortcut: string
  onOpenSettings: () => Promise<boolean>
  onOpenHelp: () => Promise<boolean>
}) {
  const id = useId()
  const [isOpen, setIsOpen] = useState(false)
  const closing = useMenuFocus(isOpen)
  /** The window that did not open. */
  const [refused, setRefused] = useState<'Settings' | 'Help' | null>(null)
  const { opacity } = windowSettings
  const leave = (
    name: 'Settings' | 'Help',
    open: () => Promise<boolean>,
  ): void => {
    setRefused(null)
    void open().then((isShown) => {
      // The reason stands beside the button, so this stays open with it.
      if (isShown) setIsOpen(false)
      else setRefused(name)
    })
  }
  const keys = [
    ...EDITOR_KEYS,
    { label: 'Show or hide LiveEditor', accelerator: shortcut },
  ].filter(({ accelerator }) => accelerator !== '')
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Options and help"
          title="Options and help"
          className="data-[state=open]:bg-accent"
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Options and help"
        {...closing}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement)
            focusStart(
              event.currentTarget.querySelector<HTMLElement>(
                'button:enabled, [role=slider]',
              ),
            )
        }}
        className="w-72 max-w-[calc(100vw-1rem)] space-y-4 p-4 text-sm"
      >
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={`${id}-spaces`} className="leading-5">
            Show on all desktops
          </Label>
          <Switch
            id={`${id}-spaces`}
            checked={windowSettings.spacesTrackingEnabled}
            disabled={windowSettings.isUpdatingSpacesTracking}
            onCheckedChange={windowSettings.handleSpacesTrackingChange}
          />
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4 font-medium">
            <span id={`${id}-opacity`}>Window opacity</span>
            <span className="type-data text-muted-foreground">
              {Math.round(opacity * 100)}%
            </span>
          </div>
          <Slider
            aria-labelledby={`${id}-opacity`}
            min={LIVE_EDITOR_OPACITY_MIN}
            max={LIVE_EDITOR_OPACITY_MAX}
            step={LIVE_EDITOR_OPACITY_STEP}
            value={[opacity]}
            onValueChange={windowSettings.handleOpacityValueChange}
          />
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <dl
          aria-label="Keys"
          className="grid grid-cols-[1fr_auto] gap-y-2 border-t border-border pt-3 text-xs text-muted-foreground"
        >
          {keys.map(({ label, accelerator }) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd className="text-right text-foreground">
                {/* A Mac keyboard has the word on this key, and every other hint names it so. */}
                {accelerator.endsWith('Return')
                  ? finishKeys()
                  : formatAcceleratorForDisplay(accelerator, 'darwin')}
              </dd>
            </Fragment>
          ))}
        </dl>
        <div className="-mx-2 -mb-2 border-t border-border pt-2">
          <Button
            variant="ghost"
            className="w-full justify-between px-2"
            onClick={() => leave('Settings', onOpenSettings)}
          >
            Settings…
            <kbd className="font-sans text-xs font-normal text-muted-foreground pointer-coarse:hidden">
              ⌘,
            </kbd>
          </Button>
          <Button
            variant="ghost"
            className="w-full justify-start px-2"
            title="Opens in your browser"
            onClick={() => leave('Help', onOpenHelp)}
          >
            Help
          </Button>
          {refused && (
            <p role="alert" className="px-2 pt-1 text-destructive">
              Could not open {refused}. Your writing is saved. Please try again.
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
