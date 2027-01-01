import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import { cn } from '@corelive/live-editor/cn'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { useInitialEffect } from '@corelive/live-editor/hooks/use-initial-effect'
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'

import { Line, useAppPlace } from './MoveToApplications'
import { DismissButton } from './NativeFooter'
import { UpdateButton } from './UpdateButton'
import { useMainValue } from './useMainValue'
import { useSteadyPress } from './useSteadyPress'

/** How long nobody has to use LiveEditor before the line of an update may take its place. */
const REST_TO_COME_MS = 5_000
/** Before the place goes away again. The second half of a double-click on × falls into it, and not into the note. */
const REST_TO_GO_MS = 1_000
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

/** Gives the line its place above the save line, and takes it away, only while nobody uses LiveEditor.
 *
 * Both change the height of the note. Nobody types, dictates, scrolls or moves the pointer in the window then, and
 * no Japanese word is open.
 * @param isWanted - The line has something to say.
 * @example const hasPlace = usePlaceAtRest(update !== null)
 */
function usePlaceAtRest(isWanted: boolean): boolean {
  const [hasPlace, setHasPlace] = useState(false)
  // Somebody can look at the candidates of a word for long, and may have begun it before the update was found.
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
  useCycleEffect(() => {
    if (isWanted === hasPlace) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const startAgain = (): void => {
      clearTimeout(timer)
      timer = setTimeout(
        () => {
          // The end of the word starts the time again.
          if (!isComposing.current) setHasPlace(isWanted)
        },
        isWanted ? REST_TO_COME_MS : REST_TO_GO_MS,
      )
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
  }, [isWanted, hasPlace])
  return hasPlace
}

/** Keeps the caret in sight when a note has just lost height at its lower edge, so that the next letter moves nothing.
 * A caret that was out of sight before stays there: its writer reads another part of the note.
 * @example keepCaretInSight(field, 40)
 */
function keepCaretInSight(note: HTMLTextAreaElement, lostHeight: number): void {
  /** Compares the caret with the end of the row that stands so many pixels above the lower edge. */
  const isCaretBelow = (pixels: number): boolean => {
    const { left, bottom } = note.getBoundingClientRect()
    const end = document.caretPositionFromPoint?.(
      left + note.clientWidth - 1,
      bottom - pixels,
    )
    return end?.offsetNode === note && note.selectionEnd > end.offset
  }
  const rowHeight = parseFloat(getComputedStyle(note).lineHeight)
  // The row of the caret is whole.
  if (!isCaretBelow(rowHeight)) return
  note.scrollBy(0, lostHeight)
  // Not even its upper edge can be seen, and so it was before.
  if (isCaretBelow(1)) note.scrollBy(0, -lostHeight)
}

/** Keeps a held key away from the field that gets the focus next: it belongs to the button that it pressed.
 * Without this, a Return that is still down would replace what is selected in the note.
 * @example ignoreHeldKey()
 */
function ignoreHeldKey(): void {
  const ignore = (event: globalThis.KeyboardEvent): void => {
    if (event.repeat) event.preventDefault()
  }
  window.addEventListener('keydown', ignore, true)
  window.addEventListener(
    'keyup',
    () => window.removeEventListener('keydown', ignore, true),
    { capture: true, once: true },
  )
}

/**
 * The line that says that a newer CoreLive is available or ready, with one button for the next step.
 *
 * {@link NativeEditor} shows it between the note and the save line. It comes by itself, so it takes no key from
 * somebody who writes (#336): it waits for a rest, never takes the focus, and no button changes its meaning
 * under the focus. Writing that is not saved comes before it.
 * @param note - The field of the note, whose caret stays in sight when the line comes.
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
  /** The focus is in the line, or was there when its button went away. */
  const hasFocus = useRef(false)
  const found = useMainValue(api.update)
  const place = useAppPlace(api.place)
  const update = hasStatusLine && place?.message ? null : found
  const hasPlace = usePlaceAtRest(update !== null)
  const dismissal = useSteadyPress(update?.message ?? '')
  const isEmpty = update === null || isUnsaved

  useLayoutEffect(() => {
    if (hasPlace && note.current && line.current)
      keepCaretInSight(note.current, line.current.offsetHeight)
  }, [hasPlace, note])

  const leaveEmptyLine = useEffectEvent((): void => {
    if (!isEmpty || !hasFocus.current) return
    hasFocus.current = false
    ignoreHeldKey()
    onGoOn()
  })
  useLayoutEffect(() => leaveEmptyLine(), [isEmpty])

  const restart = async (): Promise<void> => {
    const before = document.activeElement
    // Leaving the field ends a Japanese word, so the word is saved too.
    if (before instanceof HTMLElement) before.blur()
    if (await api.update.restart().catch(() => false)) return
    // CoreLive stays open, so the writer goes on where they were.
    if (before instanceof HTMLElement && !line.current?.contains(before))
      before.focus()
    else onGoOn()
  }

  /** Gives a letter to the note, which a writer meant. The field has the focus before the letter is written. */
  const passToNote = (event: KeyboardEvent): void => {
    const isLetter =
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.metaKey &&
      !event.ctrlKey
    if (isLetter) note.current?.focus()
  }

  if (!hasPlace) return <Line message={null} ref={line} />
  return (
    <Line
      message={update?.message ?? ''}
      ref={line}
      role="group"
      aria-label="Update"
      // The first stop of the Tab key is no button. Somebody who meant an indent, or the button that finishes a
      // line, must not restart CoreLive with the next Space or Return.
      tabIndex={isEmpty ? undefined : 0}
      className={cn(
        'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        isEmpty && 'invisible',
      )}
      onFocus={() => {
        hasFocus.current = true
      }}
      onBlur={() => {
        hasFocus.current = false
      }}
      onKeyDown={passToNote}
      // A press leaves the caret where it is, so the writer goes on typing in the note.
      onMouseDown={(event) => event.preventDefault()}
    >
      {update && (
        <>
          <UpdateButton
            update={update}
            className="text-[13px] text-foreground"
            onDownload={() => void api.update.download(update.version)}
            onRestart={() => void restart()}
            onLeave={() => line.current?.focus()}
          />
          <DismissButton
            {...dismissal.begin}
            label="Dismiss update message"
            onDismiss={(event) => {
              if (dismissal.isMeant(event))
                void api.update.dismiss(update.message)
            }}
          />
        </>
      )}
    </Line>
  )
}
