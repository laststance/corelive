import type { AppUpdate } from '@corelive/desktop-contract/app-update'
import { cn } from '@corelive/live-editor/cn'
import { Button } from '@corelive/live-editor/ui/button'
import { useEffectEvent, useLayoutEffect, useRef } from 'react'

import { pressOnce } from './pressOnce'

/** Two buttons, of which one can be seen: a press that began on Download ends nowhere when Restart takes its place.
 * Both stay in the page, because Chromium ends a step of Command+Z when an element leaves it between two letters. */
const LABELS = ['Download', 'Restart'] as const

/**
 * The one button for the next step of an update: **Download**, and **Restart** once it is ready.
 *
 * {@link UpdateLine} and {@link AppUpdateSettings} show it. A restart that nobody asked for would take the window
 * from somebody who writes, so the button never turns into Restart under the focus or under a press.
 * @param onLeave - Takes the focus to something that is no button, just before the words of this one change.
 * @example <UpdateButton update={update} onDownload={download} onRestart={restart} onLeave={leave} />
 */
export function UpdateButton({
  update: { step },
  className,
  onDownload,
  onRestart,
  onLeave,
}: {
  update: AppUpdate
  className?: string
  onDownload: () => void
  onRestart: () => void
  onLeave: () => void
}) {
  const isBusy = step === 'downloading' || step === 'restarting'
  const label =
    step === 'ready' || step === 'restarting' ? 'Restart' : 'Download'
  const hasFocus = useRef(false)
  const leave = useEffectEvent((): void => {
    if (!hasFocus.current) return
    hasFocus.current = false
    onLeave()
  })
  useLayoutEffect(() => leave(), [label])
  return LABELS.map((name) => (
    <Button
      key={name}
      type="button"
      variant="outline"
      size="sm"
      hidden={name !== label}
      className={cn('shrink-0 aria-disabled:opacity-50', className)}
      // Turned off, it would lose the focus to the page.
      aria-disabled={isBusy}
      onFocus={() => {
        hasFocus.current = true
      }}
      onBlur={() => {
        hasFocus.current = false
      }}
      onKeyDown={pressOnce}
      onClick={({ detail }) => {
        // The second half of a double-click lands on whatever is there by now.
        if (detail > 1 || isBusy) return
        if (name === 'Restart') onRestart()
        else onDownload()
      }}
    >
      {name}
    </Button>
  ))
}
