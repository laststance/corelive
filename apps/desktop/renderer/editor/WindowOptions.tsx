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
import { useId, useState } from 'react'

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
 * @param onOpenSettings - Shows the Settings window.
 * @example <WindowOptions windowSettings={windowSettings} error={null} onOpenSettings={openSettings} />
 */
export function WindowOptions({
  windowSettings,
  error,
  onOpenSettings,
}: {
  windowSettings: EditorWindowSettings
  error: string | null
  onOpenSettings: () => void
}) {
  const id = useId()
  const [isOpen, setIsOpen] = useState(false)
  const { opacity } = windowSettings
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Window options"
          title="Window options"
          className="data-[state=open]:bg-accent"
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Window options"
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
        <div className="-mx-2 -mb-2 border-t border-border pt-2">
          <Button
            variant="ghost"
            className="w-full justify-between px-2"
            onClick={() => {
              setIsOpen(false)
              onOpenSettings()
            }}
          >
            Settings…
            <kbd className="font-sans text-muted-foreground">⌘ ,</kbd>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
