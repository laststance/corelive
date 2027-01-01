'use client'

import {
  isAtFinishedEnd,
  lineAtCaret,
  rowAt,
  splitFinishedLine,
  titleStartAt,
} from '@corelive/live-editor/checkbox-lines'
import {
  FinishedCheck,
  FinishedLineChecks,
} from '@corelive/live-editor/finished-line-checks'
import { FinishedLineStrikes } from '@corelive/live-editor/finished-line-strikes'
import {
  getHeatmapIntensityFromCount,
  HEATMAP_LEVEL_NUMBERS,
  HEATMAP_LEVEL_TOKENS,
} from '@corelive/live-editor/heatmap-intensity'
import { isEditorComposing } from '@corelive/live-editor/keep-line'
import { ChevronDown, Ellipsis, Redo2, Undo2, X } from 'lucide-react'
import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useMounted } from '@/hooks/use-mounted'
import { cn } from '@/lib/utils'

import { WINDOW_CLASS } from '../_components/windowClass'

import {
  DEMO_NOTE_MAX_LENGTH,
  EXAMPLE_NOTE,
  finishLine,
  followText,
  type DemoNote,
} from './demoNote'
import { keptNote } from './keptNote'
import { change, redo, undo, type NoteHistory } from './noteHistory'
import { YearPicture } from './YearPicture'

/** The text of the field and of its layer has to break at the same letters, so both share these. */
const FIELD_PADDING_CLASS = 'px-5 sm:px-6'
const FIELD_FONT_CLASS = 'font-sans'
const FIELD_FONT_STYLE = { fontSize: '24px', lineHeight: 1.5 }

/** The layers over the field, which draw the strikes and the check marks. */
const LAYER = {
  paddingClassName: FIELD_PADDING_CLASS,
  fontClassName: FIELD_FONT_CLASS,
  fontStyle: FIELD_FONT_STYLE,
}

const NOTE_ROWS = 5

const CLOCK = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
})

/** The keyboard of a visitor never changes while a page is open. */
const subscribeToNothing = () => (): void => {}
const isApple = (): boolean => /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Tells which words are printed on the keys. The page is for the Mac, so it starts with those. */
function useIsApple(): boolean {
  return useSyncExternalStore(subscribeToNothing, isApple, () => true)
}

/** The open line is the last one, so the first press of the keys belongs there. */
const FIRST_HISTORY: NoteHistory = {
  past: [],
  present: { note: EXAMPLE_NOTE, caret: EXAMPLE_NOTE.text.length },
  future: [],
  run: null,
}

/** Finds where the next letter means a new line: right behind the words of a finished one.
 * @returns The caret, or null when it stands anywhere else.
 * @example nextLineAt('- [x] Ship it', 13) // => 13
 */
const nextLineAt = (text: string, caret: number): number | null =>
  isAtFinishedEnd(text, caret) ? caret : null

/** Finishes the line that the keys mean: the one with the caret, or the one above an empty row.
 * @example finishAt(EXAMPLE_NOTE, EXAMPLE_NOTE.text.length, Date.now())
 */
const finishAt = (note: DemoNote, caret: number, now: number) =>
  finishLine(note, lineAtCaret(note.text, caret), now)

/** Finds the hidden "- [x] " around a place in the note.
 * @returns Its two ends, or null when the place is not between its letters.
 * @example markAround('- [x] Ship it', 5) // => [0, 6]
 */
const markAround = (text: string, place: number): [number, number] | null => {
  const { row, start } = rowAt(text, place)
  const markStart = start + row.length - row.trimStart().length
  // More spaces than the one behind the bracket belong to the words.
  const markEnd = splitFinishedLine(row) ? start + row.indexOf(']') + 2 : start
  return place > markStart && place < markEnd ? [markStart, markEnd] : null
}

/**
 * Takes a check mark away as a whole when a part of its hidden "- [x] " was deleted. The rest of the
 * letters would mean nothing to a visitor, and without the mark the line is open again.
 *
 * It looks at the text and not at the keys, because a phone and an input method delete without Backspace.
 * @param before - The note before the change.
 * @param after - The note after it.
 * @param caret - The caret after it.
 * @returns The note without the mark, or null when nothing was only deleted, or no mark was cut.
 * @example deleteWholeMarks('- [x] Ship it', '- [x]Ship it', 5) // => { text: 'Ship it', caret: 0 }
 */
const deleteWholeMarks = (
  before: string,
  after: string,
  caret: number,
): { text: string; caret: number } | null => {
  const end = caret + before.length - after.length
  if (end <= caret || after !== before.slice(0, caret) + before.slice(end))
    return null
  const from = markAround(before, caret)?.[0]
  const to = markAround(before, end)?.[1]
  if (from === undefined && to === undefined) return null
  return {
    text: before.slice(0, from ?? caret) + before.slice(to ?? end),
    caret: from ?? caret,
  }
}

/**
 * Puts text that arrived right behind a finished line onto the next line, as the app does.
 *
 * It looks at the text after it arrived and not at the keys before: dictation, an input method and a
 * paste write without a key, and a line break that comes first would take their place.
 * @param before - The note before the text arrived.
 * @param after - The note with it.
 * @param place - Where the finished line ends.
 * @param caret - The caret after it.
 * @param isTyped - It came from a key, and not from a paste.
 * @returns The note with the text on the next line, or null when something else happened there.
 * @example goOnBelow('- [x] Run', '- [x] RunEat', 9, 12) // => { text: '- [x] Run\nEat', caret: 13 }
 */
const goOnBelow = (
  before: string,
  after: string,
  place: number,
  caret: number,
  isTyped = false,
): { text: string; caret: number } | null => {
  const end = place + after.length - before.length
  const arrived = after.slice(place, end)
  if (
    arrived === '' ||
    arrived.startsWith('\n') ||
    after !== before.slice(0, place) + arrived + before.slice(place)
  )
    return null
  // The new line stands for the space that somebody types between two things.
  const words = isTyped && arrived === ' ' ? '' : arrived
  return {
    text: `${before.slice(0, place)}\n${words}${before.slice(place)}`,
    caret: place + 1 + Math.min(words.length, Math.max(0, caret - place)),
  }
}

/**
 * Scrolls the list of today to the newest line, and nothing else. A line that is longer than the list
 * shows its beginning, with its time.
 *
 * `scrollIntoView` scrolls the page too. On a phone the list stands below the note, so the button
 * left the finger that had just pressed it.
 * @example bringIntoList(listRef.current)
 */
function bringIntoList(list: HTMLUListElement | null): void {
  const row = list?.querySelector('[data-newest]')
  if (!list || !row) return
  const room = list.getBoundingClientRect()
  const { top, bottom } = row.getBoundingClientRect()
  if (top < room.top || bottom - top > room.height)
    list.scrollTop += top - room.top
  else if (bottom > room.bottom) list.scrollTop += bottom - room.bottom
}

/** How long a second click counts as part of the first one and not as a new wish. */
const DOUBLE_CLICK_MS = 500

/** What a button of the note does. */
type Press = 'finish' | 'write' | 'undo' | 'redo'

/** Draws the note as text before the scripts run, when no field can follow it yet. */
function StaticNote({ text }: { text: string }) {
  return (
    <p
      className={`${FIELD_PADDING_CLASS} ${FIELD_FONT_CLASS} whitespace-pre-wrap`}
      style={{
        ...FIELD_FONT_STYLE,
        // The height of the field that takes its place, so nothing below it moves.
        minHeight: `${NOTE_ROWS * FIELD_FONT_STYLE.lineHeight}em`,
      }}
    >
      {text.split('\n').map((line, index) => {
        const finished = splitFinishedLine(line)
        return (
          <span key={index} className="block">
            {finished ? (
              <>
                <FinishedCheck>{finished.prefix}</FinishedCheck>
                <s className="decoration-muted-foreground decoration-2">
                  {finished.title}
                </s>
              </>
            ) : (
              line
            )}
          </span>
        )
      })}
    </p>
  )
}

/**
 * The top row of the real window. It is a picture: the page has one note, and nothing here to open.
 *
 * It has the names and the order of LiveEditor, so that a visitor finds the same window after the
 * download. All but the category stand in the quiet color, because nobody can press them here.
 */
function WindowRow() {
  return (
    <div
      aria-hidden="true"
      className="flex h-12 cursor-default items-center justify-between border-b px-5 text-sm font-medium whitespace-nowrap select-none sm:px-6"
    >
      <span className="flex items-center gap-2 text-[15px]">
        General
        <ChevronDown className="size-4 text-muted-foreground" />
      </span>
      <span className="flex items-center gap-4 text-muted-foreground sm:gap-6">
        <span className="max-[359px]:hidden">Details</span>
        <span>Your year</span>
        <Ellipsis className="size-4" />
        <X className="size-4" />
      </span>
    </div>
  )
}

/** Today in one look: its square, and how many things are done. */
function TodaySummary({ count }: { count: number }) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="size-8 rounded-[5px] [forced-color-adjust:none] motion-safe:transition-colors motion-safe:duration-[400ms] motion-safe:ease-out"
        style={{
          backgroundColor:
            HEATMAP_LEVEL_TOKENS[getHeatmapIntensityFromCount(count)],
        }}
      />
      <div>
        <h2 className="type-h3 leading-tight">Today</h2>
        <p role="status" className="type-small text-muted-foreground">
          {count === 0
            ? 'Rest day'
            : `${count} finished ${count === 1 ? 'line' : 'lines'}`}
        </p>
      </div>
    </div>
  )
}

/** Every finished line of the note with its time. From the sixth on it scrolls, and half a row shows that there is more. */
function TodayRows({
  finished,
  listRef,
}: {
  finished: DemoNote['finished']
  listRef: RefObject<HTMLUListElement | null>
}) {
  const newest = Math.max(...finished.map((line) => line.finishedAt ?? 0))
  return (
    <ul
      ref={listRef}
      aria-label="Finished today"
      // A list that scrolls has to be reachable with the keyboard.
      tabIndex={finished.length > 5 ? 0 : undefined}
      className="mt-2 max-h-[14.25rem] overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {finished.map((line, index) => (
        <li
          key={index}
          data-newest={
            line.finishedAt !== null && line.finishedAt === newest
              ? ''
              : undefined
          }
          className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 border-t py-2 type-body leading-6 first:border-t-0"
        >
          <span className="type-data leading-6 text-muted-foreground">
            {line.finishedAt === null
              ? 'earlier'
              : CLOCK.format(line.finishedAt)}
          </span>
          <span className="break-words">{line.title}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * The note on the start page that a visitor can use, the list of today beside it, and the year.
 *
 * It reads and draws lines with the code of the Mac app. Nothing is stored or sent: a reload brings
 * the example back.
 * @example <TryNote />
 */
export function TryNote() {
  const isScripted = useMounted()
  const [history, setHistory] = useState(keptNote.history ?? FIRST_HISTORY)
  const { note } = history.present
  /** What went over the limit last: one typed letter, or a pasted text. */
  const [refused, setRefused] = useState<'letter' | 'text' | 'finished' | null>(
    null,
  )
  const noteRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const mainButtonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const isOnApple = useIsApple()
  /** Where the caret was last, because the button takes the focus from the field. */
  const lastCaretRef = useRef(history.present.caret)
  /** The end of what was selected last, so that a refused change selects it again. */
  const lastSelectionEndRef = useRef(history.present.caret)
  const [labelCaret, setLabelCaret] = useState(history.present.caret)
  const finishedAtRef = useRef(0)
  const undoneAtRef = useRef(-DOUBLE_CLICK_MS)
  /** What the last pressed button did, for {@link isStray}. */
  const pressedRef = useRef<Press | null>(null)
  /** The kind of the letters that follow, while {@link leaveFinishedLine} inserts its line break. */
  const leavingKindRef = useRef<string | null>(null)
  /** A pointer chooses the place of the caret itself. */
  const isPointerRef = useRef(false)
  /** The note before an input method began a word behind a finished line, until it is done with the word. */
  const composedRef = useRef<{
    history: NoteHistory
    place: number
    isRefused: boolean
  } | null>(null)
  /** Where the caret stands since the last finish, Undo or Redo, when that is behind a finished line. */
  const nextLineAtRef = useRef(nextLineAt(note.text, history.present.caret))
  const hintId = useId()
  /** The button names what the keys do now, so it follows the line with the caret. */
  const canFinish = finishAt(note, labelCaret, 0) !== null

  useCycleEffect(() => {
    keptNote.history = history
  }, [history])

  /** Remembers the caret for the keys and for the label of the button. */
  const moveCaret = (caret: number): void => {
    lastCaretRef.current = caret
    lastSelectionEndRef.current = caret
    setLabelCaret(caret)
  }

  // A field that the page fills has its caret at the start. This runs once, when the field appears:
  // a second time would pull the caret out of the line that the visitor is writing.
  useCycleEffect(() => {
    if (!isScripted) return
    const end = lastCaretRef.current
    fieldRef.current?.setSelectionRange(end, end)
  }, [isScripted])

  /** Shows a step of the history with the caret of that step. */
  const show = (next: NoteHistory): void => {
    if (next === history) return
    // The field needs the new text before the caret can move, and both have to be done before the
    // next key: a caret that moves later would tear the words of a fast writer apart.
    const { caret, note: shown } = next.present
    nextLineAtRef.current = nextLineAt(shown.text, caret)
    flushSync(() => {
      setHistory(next)
      setRefused(null)
      moveCaret(caret)
    })
    fieldRef.current?.setSelectionRange(caret, caret)
    bringIntoList(listRef.current)
  }

  /** Finishes the line with the caret. An empty or finished line changes nothing, as in the app. */
  const finish = (): void => {
    const caret = lastCaretRef.current
    const result = finishAt(note, caret, Date.now())
    if (result) show(change(history, result, caret, null))
    // Whoever presses the keys twice should not think that they are broken.
    else if (splitFinishedLine(rowAt(note.text, caret).row))
      setRefused('finished')
  }

  /** Tells whether the next letters belong on a new line, because the caret is where a finished line ends. */
  const isAtNextLine = (field: HTMLTextAreaElement): boolean =>
    field.selectionStart === field.selectionEnd &&
    field.selectionStart === nextLineAtRef.current

  /**
   * Starts a new line for an input method that writes behind a line that was just finished.
   * Its word would stand on the finished line until it is done. {@link goOnBelow} does this for all other text.
   * The browser inserts the line break itself, so the word goes on behind it.
   * @param field - The note, just before the first letter.
   */
  const leaveFinishedLine = (field: HTMLTextAreaElement): void => {
    if (!isAtNextLine(field)) return
    beginWord(field.selectionStart)
    leavingKindRef.current = 'insertCompositionText'
    document.execCommand('insertText', false, '\n')
    leavingKindRef.current = null
  }

  /**
   * Refuses a change that does not fit, and says so.
   * @param field - The note, which shows the change already.
   * @param added - How many letters it has more.
   * @param lineEnd - {@link nextLineAtRef} before the change, so that a shorter text finds it again.
   */
  const refuse = (
    field: HTMLTextAreaElement,
    added: number,
    lineEnd: number | null,
  ): void => {
    nextLineAtRef.current = lineEnd
    // React would put the old text back later, and the caret behind it.
    field.value = note.text
    field.setSelectionRange(lastCaretRef.current, lastSelectionEndRef.current)
    if (composedRef.current) composedRef.current.isRefused = true
    setRefused(added === 1 ? 'letter' : 'text')
  }

  /** Remembers the note before an input method writes behind a finished line. */
  const beginWord = (place: number): void => {
    const present = { ...history.present, caret: place }
    composedRef.current = {
      history: { ...history, present },
      place,
      isRefused: false,
    }
  }

  /**
   * Tells whether a click is the second one of a double click that began on another button.
   *
   * The buttons change and move with each press, so this click meant the button that stood there before.
   * @param clicks - How many clicks the browser has counted at this place; 0 for a key.
   * @param press - What the button would do now.
   */
  const isStray = (clicks: number, press: Press): boolean => {
    if (clicks > 1 && pressedRef.current !== press) return true
    pressedRef.current = press
    return false
  }

  /** Opens an empty line at the end and puts the caret there. */
  const writeAnother = (): void => {
    // The button changes under the pointer, so the second click of a double click lands here. A finger has no
    // count of clicks in every browser, so the time decides too.
    if (performance.now() - finishedAtRef.current < DOUBLE_CLICK_MS) return
    // An empty note has its empty line already.
    if (note.text !== '') {
      const text = `${note.text.replace(/\n+$/, '')}\n`
      if (text.length > DEMO_NOTE_MAX_LENGTH) {
        setRefused('letter')
        return
      }
      const caret = text.length
      const next = { note: followText(note, text, caret, Date.now()), caret }
      show(change(history, next, lastCaretRef.current, null))
    }
    fieldRef.current?.focus()
  }

  /**
   * Does what ⌘ Enter, ⌘Z and ⇧⌘Z ask for.
   * @returns
   * - true when the keys were one of these
   * - false for every other key, and while Japanese text is being composed
   */
  const runKeys = (event: KeyboardEvent): boolean => {
    const key = event.key.toLowerCase()
    if (!(event.metaKey || event.ctrlKey) || isEditorComposing(event))
      return false
    if (key !== 'enter' && key !== 'z') return false
    event.preventDefault()
    if (key === 'z') show(event.shiftKey ? redo(history) : undo(history))
    else if (!event.repeat) finish()
    return true
  }

  // The keys also work before the first click and on the buttons of the note, but never when they
  // belong to another control or when the note is out of sight. The field has its own handler.
  useCycleEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      const box = noteRef.current
      const focused = document.activeElement
      if (!box || focused === fieldRef.current) return
      const { top, bottom } = box.getBoundingClientRect()
      const isInSight = top < window.innerHeight && bottom >= 0
      // A click on a text of the page puts the focus on <main>, and in Safari a click on a button does too.
      const isFree =
        focused === null ||
        focused === document.body ||
        focused.localName === 'main'
      if (!box.contains(focused) && !(isFree && isInSight)) return
      // The next letters belong to the note too.
      if (runKeys(event)) fieldRef.current?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  })

  return (
    <div>
      <div className={cn(WINDOW_CLASS, 'overflow-hidden bg-background')}>
        <WindowRow />
        <div
          ref={noteRef}
          className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_25rem]"
        >
          <div className="flex flex-col">
            {/* The space stands around the part that scrolls, so a long note is never cut at the frame. */}
            <div className="pt-5 pb-4 sm:pt-6 lg:pb-6">
              {isScripted ? (
                // In forced colors the layers would cover the words, so the text stands there as it is saved.
                <div className="relative forced-colors:[&>[aria-hidden]]:hidden">
                  <textarea
                    ref={fieldRef}
                    aria-label="Note to try"
                    aria-describedby={hintId}
                    rows={NOTE_ROWS}
                    placeholder="Write one thing."
                    spellCheck={false}
                    value={note.text}
                    onChange={(event) => {
                      const lineEnd = nextLineAtRef.current
                      // The caret can have left that place since. The text alone does not tell: "Call" with one
                      // more "l" looks the same, whichever "l" is new.
                      const place =
                        lineEnd === lastCaretRef.current ? lineEnd : null
                      nextLineAtRef.current = null
                      const field = event.currentTarget
                      const text = field.value
                      const caret = field.selectionStart
                      const added = text.length - note.text.length
                      const at = Date.now()
                      const { nativeEvent } = event
                      const isInput = nativeEvent instanceof window.InputEvent
                      const inputType = isInput ? nativeEvent.inputType : ''
                      const kind = leavingKindRef.current ?? inputType
                      const isComposing = isInput && nativeEvent.isComposing
                      // Another text came in place of the word that the input method had announced.
                      if (!isComposing && leavingKindRef.current === null)
                        composedRef.current = null
                      // Nobody may change the text under an input method, so its word moves when it is done.
                      if (place !== null && isComposing) beginWord(place)
                      else if (place !== null) {
                        const below = goOnBelow(
                          note.text,
                          text,
                          place,
                          caret,
                          kind === 'insertText',
                        )
                        if (below) {
                          if (below.text.length > DEMO_NOTE_MAX_LENGTH)
                            return refuse(field, added, lineEnd)
                          const next = {
                            note: followText(note, below.text, below.caret, at),
                            caret: below.caret,
                          }
                          return show(
                            change(history, next, place, { kind, at }),
                          )
                        }
                      }
                      // A cut text would lose letters without a word, so the whole change is refused.
                      // A text that gets shorter is always fine: finishing a line can go over the limit.
                      if (text.length > DEMO_NOTE_MAX_LENGTH && added > 0)
                        return refuse(field, added, lineEnd)
                      // A letter in place of the mark can look like a deletion, when it is one of the mark's own.
                      const opened = kind.startsWith('insert')
                        ? null
                        : deleteWholeMarks(note.text, text, caret)
                      if (opened) {
                        const next = {
                          note: followText(note, opened.text, opened.caret, at),
                          caret: opened.caret,
                        }
                        show(change(history, next, lastCaretRef.current, null))
                        return
                      }
                      const next = {
                        note: followText(note, text, caret, at),
                        caret,
                      }
                      setHistory(
                        change(history, next, lastCaretRef.current, {
                          kind,
                          at,
                        }),
                      )
                      setRefused(null)
                      moveCaret(caret)
                    }}
                    onSelect={(event) => {
                      const { value, selectionStart } = event.currentTarget
                      // The words are about a finished line, so they go when the caret stands on another one.
                      if (!splitFinishedLine(rowAt(value, selectionStart).row))
                        setRefused((now) => (now === 'finished' ? null : now))
                      moveCaret(selectionStart)
                      lastSelectionEndRef.current =
                        event.currentTarget.selectionEnd
                    }}
                    onCompositionEnd={(event) => {
                      const composed = composedRef.current
                      composedRef.current = null
                      if (!composed) return
                      const field = event.currentTarget
                      const { history: before, place, isRefused } = composed
                      const old = before.present.note.text
                      // With a key before it, the word has its new line already.
                      const below = goOnBelow(
                        old,
                        field.value,
                        place,
                        field.selectionStart,
                      ) ?? { text: field.value, caret: field.selectionStart }
                      const isTooLong =
                        isRefused || below.text.length > DEMO_NOTE_MAX_LENGTH
                      const isCanceled =
                        below.text.length <= old.length + 1 &&
                        below.text.trim() === old.trim()
                      if (isTooLong || isCanceled) {
                        show(before)
                        if (isTooLong) setRefused('letter')
                        return
                      }
                      // The whole word is one step from the note before it, however long the choice took.
                      const at = Date.now()
                      const next = {
                        note: followText(
                          before.present.note,
                          below.text,
                          below.caret,
                          at,
                        ),
                        caret: below.caret,
                      }
                      const input = { kind: 'insertCompositionText', at }
                      show(change(before, next, place, input))
                    }}
                    onClick={(event) => {
                      const field = event.currentTarget
                      const title = titleStartAt(
                        field.value,
                        field.selectionStart,
                      )
                      // The check mark covers "- [x] ", so a click on it means the line and not these letters.
                      if (
                        title !== null &&
                        field.selectionStart === field.selectionEnd
                      )
                        field.setSelectionRange(title, title)
                      const caret = field.selectionStart
                      // Whoever clicks behind the last line goes on writing. Behind another finished line they correct it.
                      nextLineAtRef.current =
                        field.value.slice(caret).trim() === ''
                          ? nextLineAt(field.value, caret)
                          : null
                    }}
                    onPointerDown={() => {
                      isPointerRef.current = true
                    }}
                    onBlur={() => {
                      isPointerRef.current = false
                    }}
                    onFocus={(event) => {
                      const field = event.currentTarget
                      const kept = lastCaretRef.current
                      // Safari puts the caret at the start when somebody comes with the Tab key, and does it after this event.
                      if (!isPointerRef.current)
                        requestAnimationFrame(() => {
                          if (
                            document.activeElement !== field ||
                            field.selectionEnd > 0
                          )
                            return
                          field.setSelectionRange(kept, kept)
                          moveCaret(kept)
                        })
                    }}
                    onKeyDown={(event) => {
                      // An input method takes this key before any letter arrives, so its new line has to be there now.
                      // Without room for a letter behind it, it would stay behind as an empty row.
                      if (
                        event.keyCode === 229 &&
                        !event.nativeEvent.isComposing &&
                        note.text.length + 1 < DEMO_NOTE_MAX_LENGTH
                      )
                        leaveFinishedLine(event.currentTarget)
                      // The browser reports a moved caret later than the next key.
                      lastCaretRef.current = event.currentTarget.selectionStart
                      lastSelectionEndRef.current =
                        event.currentTarget.selectionEnd
                      runKeys(event.nativeEvent)
                    }}
                    className={`${FIELD_PADDING_CLASS} ${FIELD_FONT_CLASS} block [field-sizing:content] max-h-[12.75em] min-h-[7.5em] w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground`}
                    style={FIELD_FONT_STYLE}
                  />
                  {/* The layers look for the field beside them, so nothing may stand around them. */}
                  <FinishedLineStrikes
                    {...LAYER}
                    text={note.text}
                    isMarkdown={false}
                    strikeWidthPx={2}
                  />
                  <FinishedLineChecks {...LAYER} text={note.text} />
                </div>
              ) : (
                <StaticNote text={note.text} />
              )}
            </div>
            {/* The save line of the window: what to do at the left, and the button for it at the right edge, where it
                stays when Undo and Redo appear. The Tab key comes from the note to this button first. */}
            <div className="mt-auto flex flex-col gap-x-4 gap-y-2 border-t px-5 pt-3 pb-4 sm:px-6 md:min-h-14 md:flex-row-reverse md:items-center md:justify-between md:py-1">
              <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:flex-row-reverse">
                {/* It keeps its place before the scripts run, but nobody can see or press it. */}
                <Button
                  ref={mainButtonRef}
                  variant="outline"
                  className={cn('max-sm:px-3', !isScripted && 'invisible')}
                  onClick={({ detail }) => {
                    // After Undo it gets longer, so the second click of a double click on Undo lands here.
                    // A key has no such second click, and `detail` is 0 for it.
                    const sinceUndo = performance.now() - undoneAtRef.current
                    if (detail > 0 && sinceUndo < DOUBLE_CLICK_MS) return
                    if (isStray(detail, canFinish ? 'finish' : 'write')) return
                    if (!canFinish) return writeAnother()
                    finishedAtRef.current = performance.now()
                    finish()
                  }}
                >
                  {!canFinish ? (
                    `Write ${note.text === '' ? 'a' : 'another'} line`
                  ) : (
                    <>
                      Finish the line
                      {/* A finger has no use for the keys. */}
                      <kbd className="font-sans font-normal text-muted-foreground pointer-coarse:hidden">
                        {isOnApple ? '⌘ return' : 'Ctrl Enter'}
                      </kbd>
                    </>
                  )}
                </Button>
                {history.past.length > 0 && (
                  <Button
                    variant="ghost"
                    className="max-sm:gap-1.5 max-sm:has-[>svg]:px-2"
                    onClick={({ detail }) => {
                      if (isStray(detail, 'undo')) return
                      undoneAtRef.current = performance.now()
                      show(undo(history))
                      // The button goes away with the last step, and the focus must not get lost with it.
                      if (history.past.length === 1)
                        mainButtonRef.current?.focus()
                    }}
                  >
                    <Undo2 />
                    Undo
                  </Button>
                )}
                {history.future.length > 0 && (
                  <Button
                    variant="ghost"
                    className="max-sm:gap-1.5 max-sm:has-[>svg]:px-2"
                    onClick={({ detail }) => {
                      if (isStray(detail, 'redo')) return
                      show(redo(history))
                      if (history.future.length === 1)
                        mainButtonRef.current?.focus()
                    }}
                  >
                    <Redo2 />
                    Redo
                  </Button>
                )}
              </div>
              <p
                id={hintId}
                role="status"
                className={cn(
                  // On a phone a message can need two lines, so their room is always there.
                  'type-small leading-4 text-pretty max-md:min-h-8',
                  refused ? 'text-foreground' : 'text-muted-foreground',
                  // Without scripts there is nothing to try. It keeps its place.
                  !isScripted && 'invisible',
                )}
              >
                {refused === 'letter' &&
                  `This note is full at ${DEMO_NOTE_MAX_LENGTH} characters. Delete a line to go on.`}
                {refused === 'text' &&
                  `This note takes ${DEMO_NOTE_MAX_LENGTH} characters, so the last change was left out. Paste a shorter part.`}
                {refused === 'finished' &&
                  'This line is finished already. Write the next one below it.'}
                {refused === null && (
                  <>
                    <span className="font-medium text-foreground">Try it.</span>{' '}
                    <span className="pointer-coarse:hidden">
                      Press {isOnApple ? '⌘' : 'Ctrl'} Enter, or write a line of
                      your own.
                    </span>
                    <span className="hidden pointer-coarse:inline">
                      Finish the line, or write one of your own.
                    </span>{' '}
                    {/* Whoever writes here has to know it before, so it stands at the note. */}
                    <span className="block">
                      A reload brings the example back.
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="border-t px-5 py-4 sm:px-6 lg:border-t-0 lg:border-l">
            <TodaySummary count={note.finished.length} />
            <TodayRows finished={note.finished} listRef={listRef} />
          </div>
        </div>
        <figure className="border-t px-5 py-5 sm:px-6 sm:py-6">
          <YearPicture
            todayLevel={getHeatmapIntensityFromCount(note.finished.length)}
          />
          <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 type-small text-muted-foreground">
            <span>
              {/* A phone has room for the end of it only. */}
              <span className="md:hidden">
                The last months of a made-up year.
              </span>
              <span className="max-md:hidden">A made-up year.</span> One square
              is one day, and the last one is today.
            </span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              Finished lines:
              {HEATMAP_LEVEL_TOKENS.map((color, level) => (
                <span key={color} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="size-3 rounded-[2px] [forced-color-adjust:none]"
                    style={{ backgroundColor: color }}
                  />
                  {HEATMAP_LEVEL_NUMBERS[level]}
                </span>
              ))}
            </span>
          </figcaption>
        </figure>
      </div>
      <p className="mt-4 type-small text-muted-foreground">
        {/* Without a keyboard the first sentence explains nothing. */}
        <span className="pointer-coarse:hidden">
          Enter is the return key of a Mac.{' '}
        </span>
        CoreLive keeps what you write.
      </p>
    </div>
  )
}
