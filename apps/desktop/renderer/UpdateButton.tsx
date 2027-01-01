import type { AppUpdate } from '@corelive/desktop-contract/app-update'
import { cn } from '@corelive/live-editor/cn'
import { Button } from '@corelive/live-editor/ui/button'
import { useEffectEvent, useLayoutEffect, useRef } from 'react'

import { useSteadyPress } from './useSteadyPress'

/**
 * The one button for the next step of an update: **Download**, and **Restart** once it is ready.
 *
 * {@link UpdateLine} and {@link AppUpdateSettings} show it. A restart that nobody asked for would take the window
 * from somebody who writes, so the button never turns into Restart under the focus or under a press.
 * @param onLeave - Takes the focus to something that is no button, just before the words of this one change.
 * @example <UpdateButton update={update} onDownload={download} onRestart={restart} onLeave={leave} />
 */
export function UpdateButton({
  update: { step, message },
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
  const button = useRef<HTMLButtonElement>(null)
  const { begin, isMeant } = useSteadyPress(message)
  const isBusy = step === 'downloading' || step === 'restarting'
  const label =
    step === 'ready' || step === 'restarting' ? 'Restart' : 'Download'
  const leave = useEffectEvent((): void => {
    if (button.current === document.activeElement) onLeave()
  })
  useLayoutEffect(() => leave(), [label])
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      className={cn('shrink-0 aria-disabled:opacity-50', className)}
      // Turned off, it would lose the focus to the page.
      aria-disabled={isBusy}
      {...begin}
      onClick={(event) => {
        if (!isMeant(event) || isBusy) return
        if (step === 'ready') onRestart()
        else onDownload()
      }}
    >
      {label}
    </Button>
  )
}
