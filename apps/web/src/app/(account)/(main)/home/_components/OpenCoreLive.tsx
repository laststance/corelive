import { useIsMac } from '@/hooks/useIsMac'
import { openLiveEditor } from '@/lib/openLiveEditor'

/**
 * Names the Mac app in a sentence, and opens it from a browser on a Mac.
 *
 * {@link CompletedTodos} says with it where a finished line is changed. Nobody can change one in the
 * browser, because the line in the note belongs to it.
 * @example <p>Open Details in <OpenCoreLive />.</p>
 */
export function OpenCoreLive() {
  const isOnMac = useIsMac()
  // A phone or a PC has nothing to open.
  if (!isOnMac) return <>CoreLive for Mac</>
  return (
    <button
      type="button"
      title="Opens CoreLive on this Mac"
      className="pointer-coarse:after:absolute pointer-coarse:after:-inset-3 relative cursor-pointer rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={openLiveEditor}
    >
      CoreLive for Mac
    </button>
  )
}
