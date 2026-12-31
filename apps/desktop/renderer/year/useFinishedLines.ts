import type {
  FinishedDay,
  FinishedYear,
  OfflineEditorAPI,
} from '@corelive/desktop-contract/offline-editor-api'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'

/** The most lines that main gives at once; "Show more" adds as many. */
const LINES_PER_PAGE = 100

function subscribeToVisibility(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange)
  return (): void => document.removeEventListener('visibilitychange', onChange)
}

interface Reading<T> {
  /** The newest answer; it stays while the next one is on its way. */
  value: T | null
  /** The newest question failed. */
  hasFailed: boolean
  readAgain: () => void
}

/**
 * Asks main again for each new key and drops an answer that comes too late.
 *
 * One question is on its way at a time. An arrow key that is held down then asks for the day it stops
 * at and not for each day it passes, so the storage worker is free for a line that is kept meanwhile.
 * Nothing is asked while the window cannot be seen; it asks once when it is seen again.
 * @param key - Everything that changes the answer.
 * @param read - Asks main. It runs with the values of the newest render.
 * @returns The newest answer and whether the last question failed.
 * @example const year = useReading(`${revision}:${today}`, () => host.year(generation, query))
 */
function useReading<T>(key: string, read: () => Promise<T>): Reading<T> {
  const isSeen = useSyncExternalStore(
    subscribeToVisibility,
    () => document.visibilityState === 'visible',
  )
  const [attempt, setAttempt] = useState(0)
  const [{ value, hasFailed }, setAnswer] = useState<{
    value: T | null
    hasFailed: boolean
  }>({ value: null, hasFailed: false })
  const ask = useEffectEvent(read)
  const running = useRef<Promise<void>>(Promise.resolve())
  useEffect(() => {
    if (!isSeen) return
    let isLate = false
    const askUnlessLate = async (): Promise<void> => {
      if (isLate) return
      try {
        const answer = await ask()
        if (!isLate) setAnswer({ value: answer, hasFailed: false })
      } catch {
        if (!isLate) setAnswer((previous) => ({ ...previous, hasFailed: true }))
      }
    }
    running.current = running.current.then(askUnlessLate)
    return (): void => {
      isLate = true
    }
  }, [key, isSeen, attempt])
  return {
    value,
    hasFailed,
    readAgain: (): void => setAttempt((count) => count + 1),
  }
}

/** What {@link useFinishedYear} and {@link useFinishedDay} need to ask main. */
interface Source {
  host: Pick<OfflineEditorAPI, 'year' | 'yearDay'>
  generation: number
  /** The revision of the workspace: Undo, a corrected time and a new line all raise it. */
  revision: number
  timezone: string
}

/**
 * Reads how many lines each day of the year has.
 * @example const year = useFinishedYear(source, '2026-12-31')
 */
export function useFinishedYear(
  { host, generation, revision, timezone }: Source,
  lastDay: string,
): Reading<FinishedYear> {
  const reading = useReading(
    [generation, revision, lastDay, timezone].join(' '),
    async () => ({
      ...(await host.year(generation, { lastDay, timezone })),
      timezone,
    }),
  )
  return { ...reading, value: inZone(reading.value, timezone) }
}

/** Drops an answer from before a flight: its lines can belong to another day now.
 * @example inZone(answer, 'Asia/Tokyo') // => null for an answer that was counted for New York
 */
function inZone<T extends { timezone: string }>(
  answer: T | null,
  timezone: string,
): T | null {
  return answer?.timezone === timezone ? answer : null
}

/**
 * Reads the lines of the open day.
 * @param source - Where to ask, and what makes an answer old.
 * @param day - The open day.
 * @returns The newest lines with the day they belong to, which is the day before until the answer is there.
 * @example const { value, showMore } = useFinishedDay(source, '2026-12-30')
 */
export function useFinishedDay(
  { host, generation, revision, timezone }: Source,
  day: string,
): Reading<FinishedDay & { day: string }> & { showMore: () => void } {
  const [shown, setShown] = useState({ day, pages: 1 })
  // Another day starts with its first page, also when the writer comes back to it.
  if (shown.day !== day) setShown({ day, pages: 1 })
  const pages = shown.day === day ? shown.pages : 1
  const reading = useReading(
    [generation, revision, day, timezone, pages].join(' '),
    async () => {
      const answers = await Promise.all(
        Array.from({ length: pages }, async (_, page) =>
          host.yearDay(generation, {
            day,
            timezone,
            offset: page * LINES_PER_PAGE,
            limit: LINES_PER_PAGE,
          }),
        ),
      )
      return {
        day,
        timezone,
        ...answers[0]!,
        lines: answers.flatMap((answer) => answer.lines),
      }
    },
  )
  return {
    ...reading,
    value: inZone(reading.value, timezone),
    showMore: (): void => setShown({ day, pages: pages + 1 }),
  }
}
