'use client'

import { splitFinishedLine } from '@corelive/live-editor/checkbox-lines'
import { FinishedLineStrikes } from '@corelive/live-editor/finished-line-strikes'
import {
  getHeatmapIntensityFromCount,
  HEATMAP_LEVEL_TOKENS,
} from '@corelive/live-editor/heatmap-intensity'
import { isEditorComposing } from '@corelive/live-editor/keep-line'
import { CornerDownLeft, Undo2 } from 'lucide-react'
import { useId, useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'

import {
  DEMO_NOTE_MAX_LENGTH,
  EXAMPLE_NOTE,
  findOpenLine,
  finishLine,
  followText,
  type DemoNote,
} from './demoNote'
import { YearPicture } from './YearPicture'

/** The text of the field and of its layer has to break at the same letters, so both share these. */
const FIELD_PADDING_CLASS = 'p-5 sm:p-6'
const FIELD_FONT_CLASS = 'font-sans'
const FIELD_FONT_STYLE = { fontSize: '24px', lineHeight: 1.5 }

const NOTE_ROWS = 5

const CLOCK = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
})

/** The keyboard of a visitor never changes while a page is open. */
const subscribeToNothing = () => (): void => {}
const isApple = (): boolean => /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Draws the note as text before the scripts run, when no field can follow it yet. */
function StaticNote({ text }: { text: string }) {
  return (
    <p
      className={`${FIELD_PADDING_CLASS} ${FIELD_FONT_CLASS} whitespace-pre-wrap`}
      style={{
        ...FIELD_FONT_STYLE,
        minHeight: `calc(${NOTE_ROWS} * 36px + 3rem)`,
      }}
    >
      {text.split('\n').map((line, index) => {
        const finished = splitFinishedLine(line)
        return (
          <span key={index} className="block">
            {finished ? (
              <>
                {finished.prefix}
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

/** Today, next to the note: one square, how many things are done, and each of them with its time. */
function TodayList({ note }: { note: DemoNote }) {
  const count = note.finished.length
  return (
    <div className="flex flex-col gap-4 border-t p-5 sm:p-6 lg:border-l lg:border-t-0">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="size-8 rounded-[5px] motion-safe:transition-colors motion-safe:duration-[400ms] motion-safe:ease-out"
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
              : `${count} ${count === 1 ? 'thing' : 'things'} done`}
          </p>
        </div>
      </div>
      <ul className="max-h-44 overflow-y-auto">
        {note.finished.map((line, index) => (
          <li
            key={index}
            className="type-body grid grid-cols-[5.5rem_1fr] gap-2 border-t py-2 first:border-t-0"
          >
            <span className="type-data leading-6 text-muted-foreground">
              {line.finishedAt === null
                ? 'earlier'
                : CLOCK.format(line.finishedAt)}
            </span>
            <span className="min-w-0 break-words leading-6">{line.title}</span>
          </li>
        ))}
      </ul>
    </div>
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
  const isScripted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  )
  const modifier = useSyncExternalStore(
    subscribeToNothing,
    () => (isApple() ? '⌘' : 'Ctrl'),
    () => '⌘',
  )
  const [note, setNote] = useState<DemoNote>(EXAMPLE_NOTE)
  const [beforeFinish, setBeforeFinish] = useState<DemoNote | null>(null)
  const [isTooLong, setIsTooLong] = useState(false)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  /** Where the caret was last, because the button takes the focus from the field. */
  const lastCaretRef = useRef<number | null>(null)
  const hintId = useId()
  const openLine = findOpenLine(note.text)

  /** Finishes the line at the caret. Keys on an empty or finished line change nothing. */
  const finishAt = (caret: number | null): void => {
    const result = caret === null ? null : finishLine(note, caret, Date.now())
    if (!result) return
    setBeforeFinish(note)
    setNote(result.note)
    // The field takes the new text first; then the caret goes to the end of the finished line.
    requestAnimationFrame(() =>
      fieldRef.current?.setSelectionRange(result.caret, result.caret),
    )
  }

  /** Opens an empty line at the end and puts the caret there. */
  const writeAnother = (): void => {
    const text = note.text === '' ? '' : `${note.text.replace(/\n+$/, '')}\n`
    setNote(followText(note, text, Date.now()))
    setBeforeFinish(null)
    requestAnimationFrame(() => {
      fieldRef.current?.focus()
      fieldRef.current?.setSelectionRange(text.length, text.length)
    })
  }

  // The keys also work before the first click, but never when they belong to another control.
  useCycleEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      const isFinishKey =
        event.key === 'Enter' && (event.metaKey || event.ctrlKey)
      const isNothingFocused =
        document.activeElement === null ||
        document.activeElement === document.body
      if (!isFinishKey || !isNothingFocused || event.repeat) return
      if (isEditorComposing(event)) return
      event.preventDefault()
      finishAt(findOpenLine(note.text))
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  })

  return (
    <div>
      <div className="grid overflow-hidden rounded-xl border lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col">
          {isScripted ? (
            <div className="relative">
              <textarea
                ref={fieldRef}
                aria-label="Note to try"
                aria-describedby={hintId}
                rows={NOTE_ROWS}
                spellCheck={false}
                value={note.text}
                onChange={(event) => {
                  const text = event.currentTarget.value
                  // A cut text would lose letters without a word, so the whole change is refused.
                  setIsTooLong(text.length > DEMO_NOTE_MAX_LENGTH)
                  if (text.length > DEMO_NOTE_MAX_LENGTH) return
                  setBeforeFinish(null)
                  setNote(followText(note, text, Date.now()))
                }}
                onSelect={(event) => {
                  lastCaretRef.current = event.currentTarget.selectionStart
                }}
                onKeyDown={(event) => {
                  if (
                    event.key !== 'Enter' ||
                    !(event.metaKey || event.ctrlKey)
                  )
                    return
                  if (isEditorComposing(event)) return
                  event.preventDefault()
                  if (!event.repeat)
                    finishAt(event.currentTarget.selectionStart)
                }}
                className={`${FIELD_PADDING_CLASS} ${FIELD_FONT_CLASS} block w-full resize-none bg-transparent outline-none`}
                style={FIELD_FONT_STYLE}
              />
              <FinishedLineStrikes
                text={note.text}
                isMarkdown={false}
                strikeWidthPx={2}
                paddingClassName={FIELD_PADDING_CLASS}
                fontClassName={FIELD_FONT_CLASS}
                fontStyle={FIELD_FONT_STYLE}
              />
            </div>
          ) : (
            <StaticNote text={note.text} />
          )}
          <div className="mt-auto flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 px-5 pb-5 sm:px-6 sm:pb-6">
            {isScripted &&
              (openLine === null ? (
                <Button size="lg" variant="outline" onClick={writeAnother}>
                  Write another line
                </Button>
              ) : (
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => {
                    const caret = lastCaretRef.current
                    const isOpenThere =
                      caret !== null && finishLine(note, caret, 0) !== null
                    finishAt(isOpenThere ? caret : openLine)
                  }}
                >
                  Finish this line
                  <kbd className="type-data ml-1 inline-flex min-w-14 items-center justify-end gap-1 text-muted-foreground">
                    {modifier}
                    <CornerDownLeft aria-label="Enter" className="size-3.5" />
                  </kbd>
                </Button>
              ))}
            {beforeFinish && (
              <Button
                size="lg"
                variant="ghost"
                onClick={() => {
                  setNote(beforeFinish)
                  setBeforeFinish(null)
                }}
              >
                <Undo2 />
                Undo
              </Button>
            )}
            <p
              id={hintId}
              className="type-small basis-full text-muted-foreground"
            >
              {isTooLong
                ? `This note takes ${DEMO_NOTE_MAX_LENGTH} characters. The last change did not fit and was left out.`
                : 'This note is for trying. It is gone when you reload the page.'}
            </p>
          </div>
        </div>
        <TodayList note={note} />
      </div>
      <figure className="mt-8">
        <YearPicture
          todayLevel={getHeatmapIntensityFromCount(note.finished.length)}
        />
        <figcaption className="type-small mt-3 text-muted-foreground">
          A made-up year. The last square is today. You see your own year in
          CoreLive Dashboard, with a free account.
        </figcaption>
      </figure>
    </div>
  )
}
