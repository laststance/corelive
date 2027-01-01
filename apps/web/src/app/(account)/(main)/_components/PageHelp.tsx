'use client'

import { ChevronDown, CircleHelp } from 'lucide-react'
import { useRef, useState, type ReactNode, type Ref } from 'react'
import { match } from 'ts-pattern'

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
  { count: '1', name: 'quiet day' },
  { count: '2–3', name: 'good day' },
  { count: '4–6', name: 'full day' },
  { count: '7+', name: 'very full day' },
] as const

const OPEN_HELP_EVENT = 'corelive-open-help'

/** What the page shows that is open; `failure` is a page that did not open. */
export type HelpSubject = 'days' | 'skills' | 'settings' | 'failure'

/** The article of the full help about each page. */
const ARTICLES: Record<HelpSubject, { href: string; name: string }> = {
  days: { href: '/help/dashboard', name: 'More about the Dashboard' },
  skills: { href: '/help/skill-tree', name: 'More about Skill Tree' },
  settings: { href: '/help/account', name: 'More about your account' },
  failure: {
    href: '/help/page-does-not-open',
    name: 'More about a page that does not open',
  },
}

const HELP_LINK =
  'pointer-coarse:min-h-11 inline-flex items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** A part of the questions, under its own small title.
 * @example <HelpGroup title="This page">{questions}</HelpGroup>
 */
function HelpGroup({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="pt-4 first:pt-0">
      <h3 className="pb-1 text-sm text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

/** Where the Help starts: at its top, at the list of keys, or at the open answer to "Why do my lines not arrive?". */
type HelpPart = 'top' | 'keys' | 'arrival'

/**
 * Opens the Help of the page from a control that stands elsewhere: the account menu, Settings, and Today.
 * @example openHelp('keys')
 */
export function openHelp(part: HelpPart = 'top'): void {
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
 * @param ref - The question, for a control that leads to it.
 * @example <HelpTopic question="What is a finished line?">A line that you finished.</HelpTopic>
 */
export function HelpTopic({
  ref,
  question,
  children,
}: {
  ref?: Ref<HTMLElement>
  question: string
  children: ReactNode
}) {
  return (
    <details className="group border-b">
      <summary
        ref={ref}
        className="pointer-coarse:min-h-11 -mx-2 flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-sm px-2 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
      >
        <h4>{question}</h4>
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
 * @param about - The keys of the other page are left out; Settings, which offers "Show all keys", names all.
 * @example <KeyList about="days" />
 */
function KeyList({ about }: { about: HelpSubject }) {
  const areSingleKeysOn = useSingleKeysOn()
  return (
    <dl className="divide-y">
      {KEYS.filter((entry) =>
        match(about)
          .with('days', () => !('isAboutSkills' in entry))
          .with('skills', () => !('isAboutDays' in entry))
          .with('settings', () => true)
          .with(
            'failure',
            () => !('isAboutDays' in entry) && !('isAboutSkills' in entry),
          )
          .exhaustive(),
      ).map(({ keys, action, ...rest }) => (
        <div
          key={action}
          className="flex min-h-9 items-center justify-between gap-4 py-1.5 text-sm"
        >
          <dt>
            {action}
            {about === 'settings' && 'isAboutSkills' in rest
              ? ', in Skill Tree'
              : null}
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
 * @param about - What the page shows. It chooses the keys, the colors, and the article of the full help.
 * @param children - Questions about the page that is open. On Settings and on a failed page they come first,
 * because nobody asks there what a finished line is.
 * @example <PageHelp />
 */
export function PageHelp({
  about = 'days',
  children,
  group,
}: {
  about?: HelpSubject
  children?: ReactNode
  /** More questions about the page, under a title of their own. */
  group?: { title: string; questions: ReactNode }
}) {
  const [isOpen, setIsOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const keysRef = useRef<HTMLHeadingElement>(null)
  const arrivalRef = useRef<HTMLElement>(null)
  const startPart = useRef<HelpPart>('top')
  const returnFocus = useReturnFocus(buttonRef)
  const isTouch = useIsCoarsePointer()
  useSingleKey('?', () => setIsOpen(true))
  useInitialEffect(() => {
    const open = (event: Event): void => {
      startPart.current = (event as CustomEvent<HelpPart>).detail
      setIsOpen(true)
    }
    window.addEventListener(OPEN_HELP_EVENT, open)
    return (): void => window.removeEventListener(OPEN_HELP_EVENT, open)
  })

  const comesFirst = about === 'settings' || about === 'failure'
  const pageQuestions =
    children || about === 'days' ? (
      <HelpGroup title="This page">
        {children}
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
      </HelpGroup>
    ) : null

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        // A phone has room for the word, a very narrow one has not.
        className="max-[389px]:pointer-coarse:w-11 max-sm:px-2 max-[389px]:w-9 max-[389px]:px-0"
        onClick={() => setIsOpen(true)}
      >
        <CircleHelp aria-hidden="true" />
        <span className="max-[389px]:sr-only">Help</span>
      </Button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          {...returnFocus}
          onOpenAutoFocus={(event) => {
            returnFocus.onOpenAutoFocus()
            const start = match(startPart.current)
              .with('top', () => null)
              .with('keys', () => keysRef.current)
              .with('arrival', () => arrivalRef.current)
              .exhaustive()
            startPart.current = 'top'
            if (!start) return
            event.preventDefault()
            // Who was led to a question wants its answer, not one more press.
            const topic = start.closest('details')
            topic?.setAttribute('open', '')
            start.focus()
            if (topic) topic.scrollIntoView({ block: 'nearest' })
            else start.scrollIntoView({ block: 'start' })
          }}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>Help</DialogTitle>
            <DialogDescription>
              {isTouch
                ? 'What you see here, and where it comes from.'
                : 'What you see here, where it comes from, and the keys.'}
            </DialogDescription>
            <p className="flex flex-wrap gap-x-4 text-sm">
              {[
                ARTICLES[about],
                { href: '/help', name: 'Search all help' },
              ].map(({ href, name }) => (
                <a
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={HELP_LINK}
                >
                  {name}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ))}
            </p>
          </DialogHeader>
          <div className="flex flex-col">
            {comesFirst ? pageQuestions : null}
            <HelpGroup title="Finished lines">
              <HelpTopic question="What is a finished line?">
                A line that you finished with <Kbd>⌘</Kbd> <Kbd>Enter</Kbd> in
                CoreLive for Mac. It stays with its day.
              </HelpTopic>
              <HelpTopic question="How do finished lines get here?">
                On your Mac, open Settings ▸ Account in CoreLive, sign in, and
                press Connect this Mac. The text, time and category of each
                finished line are sent. Your notes and files stay on the Mac.
              </HelpTopic>
              <HelpTopic
                ref={arrivalRef}
                question="Why do my lines not arrive?"
              >
                Look at Settings ▸ Account in CoreLive on your Mac. It says
                whether the Mac is connected, and Sync details lists what waits.
                Lines of a Mac without a connection arrive when it is back.
              </HelpTopic>
              <HelpTopic question="How do I change or undo a finished line?">
                Open Details in CoreLive for Mac. Undo and Change category are
                there, and this page follows by itself.
              </HelpTopic>
            </HelpGroup>
            {comesFirst ? null : pageQuestions}
            {group ? (
              <HelpGroup title={group.title}>{group.questions}</HelpGroup>
            ) : null}
            {/* A phone has no keys; a tablet with a keyboard is no touch screen first. */}
            {isTouch ? null : (
              <section className="space-y-1.5 border-b pb-4 pt-5">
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
                className={HELP_LINK}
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
