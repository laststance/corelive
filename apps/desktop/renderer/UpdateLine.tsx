import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import { cn } from '@corelive/live-editor/cn'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { useInitialEffect } from '@corelive/live-editor/hooks/use-initial-effect'
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'

import { Line, useAppPlace } from './MoveToApplications'
import { DismissButton } from './NativeFooter'
import { UpdateButton } from './UpdateButton'
import { useMainValue } from './useMainValue'

/** How long nobody has to use LiveEditor before the line of an update may come. */
const REST_MS = 5_000
/** Dictation and a paste bring text without a key, and a pointer may be on its way to a button. */
const ACTIVITIES = [
  'keydown',
  'input',
  'compositionend',
  'pointermove',
  'pointerdown',
  'wheel',
  'scroll',
] as const

/** Waits until nobody has typed, dictated, scrolled or moved the pointer in this window for {@link REST_MS}.
 * @param isWaiting - Something wants to be shown. False starts from the beginning.
 * @returns True from the first rest on, however busy the window gets afterwards.
 * @example const isShown = useFirstRest(update !== null)
 */
function useFirstRest(isWaiting: boolean): boolean {
  const [hasRested, setHasRested] = useState(false)
  if (!isWaiting && hasRested) setHasRested(false)
  // Somebody can look at the candidates of a Japanese word for long, and may have begun it before.
  const isComposing = useRef(false)
  useInitialEffect(() => {
    const follow = ({ type }: Event): void => {
      isComposing.current = type === 'compositionstart'
    }
    window.addEventListener('compositionstart', follow, true)
    window.addEventListener('compositionend', follow, true)
    return (): void => {
      window.removeEventListener('compositionstart', follow, true)
      window.removeEventListener('compositionend', follow, true)
    }
  })
  const isListening = isWaiting && !hasRested
  useCycleEffect(() => {
    if (!isListening) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const startAgain = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        // The end of the word starts the time again.
        if (!isComposing.current) setHasRested(true)
      }, REST_MS)
    }
    startAgain()
    const options = { capture: true, passive: true }
    for (const activity of ACTIVITIES)
      window.addEventListener(activity, startAgain, options)
    return (): void => {
      clearTimeout(timer)
      for (const activity of ACTIVITIES)
        window.removeEventListener(activity, startAgain, options)
    }
  }, [isListening])
  return isWaiting && hasRested
}

/**
 * The line that says that a newer CoreLive is available or ready, with one button for the next step.
 *
 * {@link NativeEditor} shows it between the note and the save line. It comes by itself, so it takes no key from
 * somebody who writes (#336): it waits for a rest, never takes the focus, and no button changes its meaning
 * under the focus. Writing that is not saved comes before it.
 * @param note - The field of the note, whose end stays in sight when the line comes.
 * @param hasStatusLine - The message about the Applications folder can be seen, and it goes first.
 * @param isUnsaved - The line keeps its height and is empty, so that nothing moves and nobody restarts now.
 * @param onGoOn - Puts the focus back to where the person was before the buttons of this line.
 * @example <UpdateLine api={api} note={textarea} hasStatusLine isUnsaved={false} onGoOn={goOn} />
 */
export function UpdateLine({
  api,
  note,
  hasStatusLine,
  isUnsaved,
  onGoOn,
}: {
  api: Pick<LiveEditorAPI, 'place' | 'update'>
  note: RefObject<HTMLTextAreaElement | null>
  hasStatusLine: boolean
  isUnsaved: boolean
  onGoOn: () => void
}) {
  const line = useRef<HTMLDivElement>(null)
  const update = useMainValue(api.update)
  const place = useAppPlace(api.place)
  const isPlaceFirst = hasStatusLine && Boolean(place?.message)
  const isShown = useFirstRest(update !== null && !isPlaceFirst)

  // The line takes its height from the note. What stood above the save line stands above this line then, so a
  // caret at the end of a long note stays in sight, and the next letter moves nothing.
  useLayoutEffect(() => {
    if (isShown) note.current?.scrollBy(0, line.current?.offsetHeight ?? 0)
  }, [isShown, note])

  /** Leaves the line when the focus is in it, and never takes it from anywhere else. */
  const leaveLine = (): void => {
    if (line.current?.contains(document.activeElement)) onGoOn()
  }
  const onButtonsHidden = useEffectEvent(leaveLine)
  useLayoutEffect(() => onButtonsHidden(), [isUnsaved])

  const restart = async (): Promise<void> => {
    // Leaving the field ends a Japanese word, so the word is saved too.
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
    const isLeaving = await api.update.restart().catch(() => false)
    if (!isLeaving) onGoOn()
  }

  if (!isShown || !update) return <Line message={null} ref={line} />
  return (
    <Line
      message={update.message}
      ref={line}
      role="group"
      aria-label="Update"
      // The first stop of the Tab key is no button. Somebody who meant an indent, or the button that finishes a
      // line, must not restart CoreLive with the next Space or Return.
      tabIndex={0}
      className={cn(
        'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        isUnsaved && 'invisible',
      )}
      onKeyDown={(event) => {
        // A letter belongs to the note. The field has the focus before the letter is written, so it gets it.
        if (
          event.key.length === 1 &&
          event.key !== ' ' &&
          !event.metaKey &&
          !event.ctrlKey
        )
          note.current?.focus()
      }}
      // A press leaves the caret where it is, so the writer goes on typing in the note.
      onMouseDown={(event) => event.preventDefault()}
    >
      <UpdateButton
        step={update.step}
        className="text-[13px] text-foreground"
        onDownload={() => void api.update.download()}
        onRestart={() => void restart()}
        onLeave={onGoOn}
      />
      <DismissButton
        label="Dismiss update message"
        onDismiss={() => {
          leaveLine()
          void api.update.dismiss()
        }}
      />
    </Line>
  )
}
