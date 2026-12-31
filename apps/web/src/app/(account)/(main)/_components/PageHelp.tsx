'use client'

import { ChevronDown, CircleHelp } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'

import { useReturnFocus } from '@/app/(account)/(main)/home/_components/useReturnFocus'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useIsCoarsePointer } from '@/hooks/useIsCoarsePointer'
import { useSingleKey } from '@/hooks/useSingleKey'
import { REPORT_URL } from '@/lib/constants/help'
import { HEATMAP_LEVEL_TOKENS } from '@/lib/heatmap-intensity'
import { useSingleKeysOn } from '@/lib/singleKeys'

/** What each heatmap color stands for; the ranges are the ones of {@link getDayState}. */
export const DAY_LEVELS = [
  { count: '0', name: 'rest day' },
  { count: '1', name: 'started' },
  { count: '2–3', name: 'good day' },
  { count: '4–6', name: 'full day' },
  { count: '7+', name: 'very full day' },
] as const

const OPEN_HELP_EVENT = 'corelive-open-help'

/**
 * Opens the Help of the page from a control that stands elsewhere: the account menu, and Settings.
 * @param part - `keys` starts at the list of keys.
 * @example openHelp('keys')
 */
export function openHelp(part: 'top' | 'keys' = 'top'): void {
  window.dispatchEvent(new CustomEvent(OPEN_HELP_EVENT, { detail: part }))
}

/** Keys of the signed-in pages. The ones without another key can be turned off in Settings. */
const KEYS = [
  {
    keys: ['/'],
    action: 'Search your finished lines, on the Dashboard',
    isSingle: true,
    isAboutDays: true,
  },
  {
    keys: ['↑', '↓'],
    action: 'Go from line to line in a list',
    isAboutSkills: true,
  },
  {
    keys: ['Shift'],
    action: 'Hold it to check all lines in between',
    isAboutSkills: true,
  },
  {
    keys: ['⌘', 'Enter'],
    action: 'Add the checked lines to the skill',
    isAboutSkills: true,
  },
  { keys: ['?'], action: 'Open Help', isSingle: true },
  { keys: ['⌘', 'B'], action: 'Show or hide the sidebar' },
  {
    keys: ['←', '→', '↑', '↓'],
    action: 'Move between days on the heatmap',
    isAboutDays: true,
  },
  {
    keys: ['Home', 'End'],
    action: 'First and last day on the heatmap',
    isAboutDays: true,
  },
  { keys: ['Enter'], action: 'Open the day', isAboutDays: true },
  {
    keys: ['←', '→'],
    action: 'Go to the day before or after, in an open day',
    isAboutDays: true,
  },
  {
    keys: ['K', 'J'],
    action: 'The same with letters',
    isSingle: true,
    isAboutDays: true,
  },
  { keys: ['Esc'], action: 'Close what is open' },
] as const

/** One question; its answer opens below it, so that all questions fit on the screen.
 * @example <HelpTopic question="What is a finished line?">A line that you finished.</HelpTopic>
 */
export function HelpTopic({
  question,
  children,
}: {
  question: string
  children: ReactNode
}) {
  return (
    <details className="group border-b">
      <summary className="pointer-coarse:min-h-11 -mx-2 flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-sm px-2 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <h3>{question}</h3>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
        />
      </summary>
      <div className="pb-3 text-sm leading-6 text-muted-foreground">
        {children}
      </div>
    </details>
  )
}

/** Lists the keys, and marks the ones that are turned off.
 * {@link PageHelp} shows it.
 * @param about - Without days, their keys are left out.
 * @example <KeyList about="days" />
 */
function KeyList({ about }: { about: 'days' | 'skills' }) {
  const areSingleKeysOn = useSingleKeysOn()
  return (
    <dl className="divide-y">
      {KEYS.filter(
        (entry) =>
          !(about === 'days'
            ? 'isAboutSkills' in entry
            : 'isAboutDays' in entry),
      ).map(({ keys, action, ...rest }) => (
        <div
          key={action}
          className="flex min-h-9 items-center justify-between gap-4 py-1.5 text-sm"
        >
          <dt>
            {action}
            {'isSingle' in rest && !areSingleKeysOn ? (
              <span className="text-muted-foreground"> (off)</span>
            ) : null}
          </dt>
          <dd className="flex shrink-0 gap-1">
            {keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The Help button of a signed-in page, its dialog, and the `?` key.
 *
 * {@link PageHeader} renders it, so help is one press away on every page.
 * @param about - What the page shows. Without days, the colors and keys of the heatmap are left out.
 * @param children - Questions about the page that is open; they follow the ones that everybody has first.
 * @example <PageHelp />
 */
export function PageHelp({
  about = 'days',
  children,
}: {
  about?: 'days' | 'skills'
  children?: ReactNode
}) {
  const [isOpen, setIsOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const keysRef = useRef<HTMLHeadingElement>(null)
  const startsAtKeys = useRef(false)
  const returnFocus = useReturnFocus(buttonRef)
  const isTouch = useIsCoarsePointer()
  useSingleKey('?', () => setIsOpen(true))
  useInitialEffect(() => {
    const open = (event: Event): void => {
      startsAtKeys.current =
        event instanceof CustomEvent && event.detail === 'keys'
      setIsOpen(true)
    }
    window.addEventListener(OPEN_HELP_EVENT, open)
    return (): void => window.removeEventListener(OPEN_HELP_EVENT, open)
  })

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        className="max-sm:pointer-coarse:w-11 max-sm:w-9 max-sm:px-0"
        onClick={() => setIsOpen(true)}
      >
        <CircleHelp aria-hidden="true" />
        <span className="max-sm:sr-only">Help</span>
      </Button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          {...returnFocus}
          onOpenAutoFocus={(event) => {
            returnFocus.onOpenAutoFocus()
            if (!startsAtKeys.current) return
            startsAtKeys.current = false
            event.preventDefault()
            keysRef.current?.focus()
            keysRef.current?.scrollIntoView({ block: 'start' })
          }}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>Help</DialogTitle>
            <DialogDescription>
              What you see here, where it comes from, and the keys.
            </DialogDescription>
          </DialogHeader>
          <div>
            {/* What everybody asks first, then the page that is open. */}
            <HelpTopic question="What is a finished line?">
              A line that you finished with <Kbd>⌘</Kbd> <Kbd>Enter</Kbd> in
              CoreLive for Mac. It stays with its day.
            </HelpTopic>
            <HelpTopic question="How do finished lines get here?">
              On your Mac, open Settings ▸ Account in CoreLive, sign in, and
              press Connect this Mac. The text, time and category of each
              finished line are sent. Your notes and files stay on the Mac.
            </HelpTopic>
            <HelpTopic question="Why do my lines not arrive?">
              Look at Settings ▸ Account in CoreLive on your Mac. It says
              whether the Mac is connected, and Sync details lists what waits.
              Lines of a Mac without a connection arrive when it is back.
            </HelpTopic>
            {children}
            <HelpTopic question="How do I change or undo one?">
              Open Details in CoreLive for Mac. Undo and Change category are
              there, and this page follows by itself.
            </HelpTopic>
            {about === 'days' ? (
              <HelpTopic question="What do the colors mean?">
                <p>The number of finished lines on a day, and nothing else:</p>
                <ul className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                  {DAY_LEVELS.map(({ count, name }, level) => (
                    <li key={name} className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-3.5 rounded-[3px] border"
                        style={{ backgroundColor: HEATMAP_LEVEL_TOKENS[level] }}
                      />
                      <span className="w-8 font-mono text-xs tabular-nums text-foreground">
                        {count}
                      </span>
                      {name}
                    </li>
                  ))}
                </ul>
              </HelpTopic>
            ) : null}
            {/* A phone has no keys; a tablet with a keyboard is no touch screen first. */}
            {isTouch ? null : (
              <section className="space-y-1.5 border-b py-4">
                <h3
                  ref={keysRef}
                  tabIndex={-1}
                  className="scroll-mt-6 text-sm font-semibold outline-none"
                >
                  Keys
                </h3>
                <KeyList about={about} />
              </section>
            )}
            <HelpTopic question="Is something missing or broken?">
              <a
                href={REPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="pointer-coarse:min-h-11 inline-flex items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Write to us on GitHub
                <span className="sr-only"> (opens in a new tab)</span>
              </a>{' '}
              and say what you did and what you saw.
            </HelpTopic>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
