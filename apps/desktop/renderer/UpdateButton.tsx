import type { AppUpdate } from '@corelive/desktop-contract/app-update'
import { cn } from '@corelive/live-editor/cn'
import { Button } from '@corelive/live-editor/ui/button'
import { useEffectEvent, useLayoutEffect, useRef } from 'react'

/**
 * The one button for the next step of an update: **Download**, and **Restart** once it is ready.
 *
 * {@link UpdateLine} and {@link AppUpdateSettings} show it. A restart that nobody asked for would take the window
 * from somebody who writes, so the button never turns into Restart under the focus or under a double-click.
 * @param onLeave - Takes the focus away, just before Download turns into Restart.
 * @example <UpdateButton step="available" onDownload={download} onRestart={restart} onLeave={goOn} />
 */
export function UpdateButton({
  step,
  className,
  onDownload,
  onRestart,
  onLeave,
}: {
  step: AppUpdate['step']
  className?: string
  onDownload: () => void
  onRestart: () => void
  onLeave: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  /** What the button said when the pointer went down on it. */
  const pressedStep = useRef<AppUpdate['step'] | null>(null)
  const isReady = step === 'ready'
  const isDownloading = step === 'downloading'
  const leave = useEffectEvent((): void => {
    if (button.current === document.activeElement) onLeave()
  })
  useLayoutEffect(() => leave(), [isReady])
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      className={cn('shrink-0 aria-disabled:opacity-50', className)}
      // Turned off, it would lose the focus to the page.
      aria-disabled={isDownloading}
      onPointerDown={() => {
        pressedStep.current = step
      }}
      onClick={(event) => {
        // A press that began before the last change was not meant for what the button says by now. Nor was the
        // second half of a double-click. A key and a screen reader press at once, with a detail of 0.
        if (event.detail > 1 || isDownloading) return
        if (event.detail === 1 && pressedStep.current !== step) return
        if (isReady) onRestart()
        else onDownload()
      }}
    >
      {isReady ? 'Restart' : 'Download'}
    </Button>
  )
}
