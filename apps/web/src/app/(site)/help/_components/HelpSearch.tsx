'use client'

import { Search } from 'lucide-react'
import { usePathname } from 'next/navigation'
import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { cn } from '@/lib/utils'
import { giveUpWaitingPress, openWhenThere } from '@/lib/waitingPress'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import {
  addressFor,
  findHelp,
  reasonFor,
  type SearchResult,
} from '../_content/findHelp'
import type { SearchEntry } from '../_content/searchHelp'

import { Keys } from './Keys'
import { OPEN_SEARCH_EVENT } from './openHelpSearch'
import { keepReadPage, readPages } from './readPages'

const INDEX_URL = '/help/search.json'
const QUESTIONS_URL = '/help#questions'

/** What stands in the list before a person types: the questions of a first day. */
const FIRST_QUESTIONS = [
  '/help/first-line',
  '/help/undo',
  '/help/open-from-any-app',
  '/help/where-is-my-writing',
  '/help/window-is-gone',
]

/** How many of the pages that a person read stand there too. */
const READ_PAGES_SHOWN = 3

const NOTHING: SearchResult = {
  groups: [],
  isClose: false,
  total: 0,
  words: [],
}

/** On a Mac, Control and K delete the rest of a line in every text field. */
const isSearchKey = (event: KeyboardEvent): boolean =>
  event.key.toLowerCase() === 'k' &&
  (/mac|iphone|ipad/i.test(navigator.platform) ? event.metaKey : event.ctrlKey)

type Index =
  | { state: 'none' | 'loading' | 'failed' }
  | { state: 'ready'; entries: SearchEntry[] }

const LAST_WORD_KEY = 'corelive-help-search'
/** The address of the page where somebody typed it, which then has no better words to offer. */
const TYPED_AT_KEY = 'corelive-help-search-typed-at'

/** Reads what this tab keeps about the last search; empty when the browser keeps nothing. */
function readKept(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function keep(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    // Without a storage, the next search starts empty.
  }
}

/** Tells whether a click asks for a new tab or window, which the browser opens itself. */
const isForAnotherTab = ({ metaKey, ctrlKey, shiftKey }: MouseEvent): boolean =>
  metaKey || ctrlKey || shiftKey

/** Tells whether an address leads to a place on the open page. */
const isOnThisPage = (href: string): boolean =>
  href.split('#')[0] === window.location.pathname

/** Makes the typed words bold inside a result.
 * @example <Marked text="Daily lines" words={['daily']} />
 */
function Marked({ text, words }: { text: string; words: string[] }) {
  if (words.length === 0) return text
  const pattern = new RegExp(
    // Only the beginning of a word was compared.
    `(?<![\\p{L}\\p{N}])(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'iu',
  )
  return text.split(pattern).map((part, index) =>
    // `split` puts every match at an odd place. The parts of one text never move, so the place is a safe key.
    index % 2 === 1 ? (
      <mark key={index} className="bg-transparent font-semibold text-inherit">
        {part}
      </mark>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  )
}

/**
 * Searches the help: questions, settings, menu items, buttons and agent tools.
 *
 * The start page and the frame of all other help pages show it once. ⌘K opens it from everywhere on
 * the page. No single letter does, because people who speak to their computer would open it by
 * accident (WCAG 2.1.4). The data loads when the search opens for the first time.
 * Before the scripts run, and without them, a press leads to the list of all questions.
 * @param className - Size of the button that looks like a field.
 * @param words - What the person is probably looking for, from a wrong address. The field takes these words as soon as
 * it is sure that the help has all of them. It never moves, and nothing says so when the data does not arrive.
 * @example <HelpSearch className="h-12 max-w-xl" />
 * @example <HelpSearch words={['export', 'notes']} />
 */
export function HelpSearch({
  className,
  words: wanted = [],
}: {
  className?: string
  words?: readonly string[]
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hasTyped, setHasTyped] = useState(false)
  const [index, setIndex] = useState<Index>({ state: 'none' })
  /** The result that Enter opens; a new query starts at the first one again. */
  const [chosen, setChosen] = useState('')
  /** The click asks for a new tab, which the browser opens itself. */
  const isForNewTab = useRef(false)
  /** The address of the chosen result, until the browser opens it. */
  const leavingFor = useRef<string | null>(null)
  /** What had the focus before, also when ⌘K opened the search from a link. */
  const opener = useRef<Element | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  /** A press on a touch screen is a visit, a focus and a click. Only the first one loads. */
  const isLoading = useRef(false)
  const pathname = usePathname()
  /** The pages that a person read before this one, as they were when the search opened. */
  const [read, setRead] = useState<string[]>([])

  useCycleEffect(() => keepReadPage(pathname), [pathname])

  const load = async (): Promise<void> => {
    if (isLoading.current || index.state === 'ready') return
    isLoading.current = true
    setIndex({ state: 'loading' })
    try {
      const answer = await fetch(INDEX_URL)
      if (!answer.ok)
        throw new Error(`The search data has status ${answer.status}`)
      setIndex({
        state: 'ready',
        entries: (await answer.json()) as SearchEntry[],
      })
    } catch {
      setIndex({ state: 'failed' })
    } finally {
      isLoading.current = false
    }
  }
  useCycleEffect(() => {
    if (index.state !== 'failed') return
    const loadAgain = (): void => void load()
    window.addEventListener('online', loadAgain)
    return (): void => window.removeEventListener('online', loadAgain)
  }, [index.state])
  const wantedQuery = wanted.join(' ')
  useCycleEffect(() => {
    if (wantedQuery !== '') void load()
  }, [wantedQuery])
  /** The wanted words, when the search has an answer to all of them. */
  const answered = useMemo((): string => {
    if (index.state !== 'ready' || wantedQuery === '') return ''
    if (readKept(TYPED_AT_KEY) === pathname) return ''
    const { total, isClose } = findHelp(index.entries, wantedQuery)
    return total > 0 && !isClose ? wantedQuery : ''
  }, [index, wantedQuery, pathname])
  /** What the field offers, until somebody has typed something better. */
  const offered = hasTyped ? '' : answered
  const open = (word = offered || readKept(LAST_WORD_KEY)): void => {
    const { activeElement } = document
    // A search that still fades out has the focus itself, and gives it back to what had it before.
    if (!panel.current)
      opener.current =
        activeElement === document.body ? button.current : activeElement
    // A result that was chosen just before opens no more.
    leavingFor.current = null
    setIsOpen(true)
    setQuery(word)
    setRead(readPages().filter((path) => path !== pathname))
    void load()
  }

  /** Typing replaces the word of the last search. Later the word is the person's own, and nothing selects it. */
  const startTyping = (): void => {
    const field = panel.current?.querySelector('input')
    field?.focus()
    field?.select()
  }

  // A search that opens again while it fades out is still the same one, so `onOpenAutoFocus` does not come.
  useCycleEffect(() => {
    if (isOpen) startTyping()
  }, [isOpen])

  // The data can come when the search is open already. Nobody has typed yet, so the words of the address come in with
  // it, selected and before the next key: a letter that somebody types always replaces them.
  if (isOpen && offered !== '' && query !== offered) setQuery(offered)
  useLayoutEffect(() => {
    if (offered !== '') panel.current?.querySelector('input')?.select()
  }, [offered, query])

  /** The next search starts with the same word. */
  const close = (): void => {
    keep(LAST_WORD_KEY, query)
    setIsOpen(false)
    setChosen('')
  }

  useCycleEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isSearchKey(event)) return
      event.preventDefault()
      if (isOpen) close()
      else open()
    }
    const onOpenSearch = (event: Event): void => {
      if (event instanceof CustomEvent) open(String(event.detail))
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener(OPEN_SEARCH_EVENT, onOpenSearch)
    return (): void => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpenSearch)
    }
  })

  const { groups, isClose, total, words } = useMemo((): SearchResult => {
    if (index.state !== 'ready') return NOTHING
    if (query.trim()) return findHelp(index.entries, query)
    // An address without a page, or the start of the help, is no entry.
    const entriesOf = (paths: readonly string[]): SearchEntry[] =>
      paths.flatMap(
        (path) => index.entries.find(({ href }) => href === path) ?? [],
      )
    const again = entriesOf(read).slice(0, READ_PAGES_SHOWN)
    return {
      ...NOTHING,
      groups: [
        { group: 'Pages you read', entries: again },
        {
          group: 'Try one of these',
          entries: entriesOf(FIRST_QUESTIONS).filter(
            (entry) => !again.includes(entry) && entry.href !== pathname,
          ),
        },
      ].filter(({ entries }) => entries.length > 0),
    }
  }, [index, query, read, pathname])
  const count = groups.reduce((sum, { entries }) => sum + entries.length, 0)
  const first = groups[0]?.entries[0]?.href ?? ''

  useCycleEffect(() => {
    // cmdk names the result before the last change, so a screen reader would say another one than Enter opens.
    const chosenResult = panel.current?.querySelector(
      '[cmdk-item][aria-selected="true"]',
    )
    const field = panel.current?.querySelector('input')
    if (chosenResult?.id)
      field?.setAttribute('aria-activedescendant', chosenResult.id)
    else field?.removeAttribute('aria-activedescendant')
  })

  /** The browser itself opens the address, so that a row on this or another page gets the focus. */
  const leaveFor = (href: string): void => {
    leavingFor.current = href
    close()
    // A row of this page can only take the focus after the dialog has let it go.
    if (isOnThisPage(href)) return
    if (navigator.onLine) window.location.assign(href)
    // A new document would be the error page of the browser now. The notice says that the page waits.
    else {
      const title =
        index.state === 'ready'
          ? index.entries.find((entry) => entry.href === href)?.title
          : undefined
      openWhenThere(title ? `“${title}”` : 'The page', href)
    }
  }

  return (
    <>
      {/* A form, because the browser sends it without any script. */}
      <form action={QUESTIONS_URL} className="contents">
        <Button
          ref={button}
          type="submit"
          variant="outline"
          aria-keyshortcuts="Meta+K Control+K"
          onClick={(event) => {
            event.preventDefault()
            // Safari focuses the part of the page around it, and the closed search returns to where the keyboard was.
            event.currentTarget.focus()
            open()
          }}
          // A moment before the press, so that the first letter already finds something.
          onPointerEnter={() => void load()}
          onFocus={() => void load()}
          className={cn(
            'h-10 w-full justify-start gap-2 px-3 font-normal text-muted-foreground',
            className,
          )}
        >
          <Search aria-hidden="true" />
          <span className="truncate">
            Search the help
            {offered ? (
              <>
                {' for '}
                <span className="text-foreground">“{offered}”</span>
              </>
            ) : null}
          </span>
          <span
            aria-hidden="true"
            className="ml-auto max-sm:hidden pointer-coarse:hidden"
          >
            ⌘K
          </span>
        </Button>
      </form>
      <Dialog open={isOpen} onOpenChange={(next) => (next ? open() : close())}>
        <DialogContent
          ref={panel}
          showCloseButton={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            startTyping()
          }}
          onEscapeKeyDown={(event) => {
            // Escape in an open conversion, for example of Japanese, belongs to the conversion.
            if (event.isComposing) event.preventDefault()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            // It comes a moment after the search is gone. When that is open again, the keyboard stays there.
            if (panel.current) return
            const href = leavingFor.current
            leavingFor.current = null
            // The place that opens takes the focus, not the button behind the dialog.
            if (href !== null && isOnThisPage(href)) {
              const isSameRow = href.endsWith(window.location.hash || '#')
              window.location.assign(href)
              // The same address again is no change for the browser, and the filter may hide the row.
              if (isSameRow)
                window.dispatchEvent(new HashChangeEvent('hashchange'))
            } else if (
              // Without a connection this page stays, and the keyboard goes on where it was.
              (href === null || !navigator.onLine) &&
              opener.current instanceof HTMLElement
            )
              opener.current.focus()
          }}
          className="top-[10vh] flex max-h-[80vh] translate-y-0 flex-col gap-0 overflow-hidden p-0 max-sm:top-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0 sm:max-w-2xl"
        >
          <DialogTitle className="sr-only">Search the help</DialogTitle>
          <DialogDescription className="sr-only">
            Type a word. The arrow keys choose a result, and Enter opens it.
          </DialogDescription>
          <Command
            label="Search the help"
            shouldFilter={false}
            loop
            value={chosen || first}
            onValueChange={setChosen}
            // cmdk opens a result with every Enter, also with one on a button or a link, and while it fades out.
            onKeyDownCapture={(event) => {
              if (
                event.key === 'Enter' &&
                (!isOpen || !(event.target instanceof HTMLInputElement))
              )
                event.stopPropagation()
            }}
            className="h-auto min-h-0 flex-1 **:data-[slot=command-input-wrapper]:h-14 **:data-[slot=command-input-wrapper]:gap-3 **:data-[slot=command-input-wrapper]:px-4"
          >
            <div className="flex items-center border-b **:data-[slot=command-input-wrapper]:flex-1 **:data-[slot=command-input-wrapper]:border-b-0">
              <CommandInput
                value={query}
                onValueChange={(next) => {
                  // A page that waits for the connection would open over the words.
                  giveUpWaitingPress()
                  setQuery(next)
                  // Not only when it closes, because a page can also load itself again.
                  keep(LAST_WORD_KEY, next)
                  keep(TYPED_AT_KEY, pathname)
                  setHasTyped(true)
                  setChosen('')
                }}
                placeholder="What are you looking for?"
                className="text-base"
              />
              <Button
                variant="ghost"
                size="sm"
                className="mr-2"
                onClick={close}
              >
                Close
              </Button>
            </div>
            {isClose && (
              <p className="px-5 pt-3 text-muted-foreground">
                {words.length === 1
                  ? 'Nothing has this word. This is close:'
                  : 'Nothing has all of these words. This is close:'}
              </p>
            )}
            <CommandList
              className={cn(
                'max-h-none min-h-0 flex-1 scroll-py-2 p-2',
                count === 0 && 'hidden',
              )}
            >
              {groups.map(({ group, entries }) => (
                <CommandGroup
                  key={group}
                  heading={group}
                  className="p-0 pb-2 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:py-2"
                >
                  {entries.map((entry) => {
                    const target = addressFor(entry, words)
                    return (
                      <CommandItem
                        key={entry.href}
                        value={entry.href}
                        onSelect={() => {
                          if (!isForNewTab.current) leaveFor(target)
                          isForNewTab.current = false
                        }}
                        className="group/result flex-col items-start gap-0.5 px-3 py-2"
                        asChild
                      >
                        {/* A real link, so that ⌘ and a click open it in a new tab. */}
                        <a
                          href={target}
                          tabIndex={-1}
                          onClick={(event) => {
                            isForNewTab.current = isForAnotherTab(event)
                            if (!isForNewTab.current) event.preventDefault()
                          }}
                        >
                          <span className="type-body text-foreground">
                            <Marked text={entry.title} words={words} />
                            {entry.place && (
                              <span className="text-muted-foreground group-data-[selected=true]/result:text-foreground">
                                {' · '}
                                {entry.place}
                              </span>
                            )}
                          </span>
                          <span className="line-clamp-2 type-small text-muted-foreground group-data-[selected=true]/result:text-foreground">
                            <Marked
                              text={reasonFor(entry, words)}
                              words={words}
                            />
                          </span>
                        </a>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              ))}
            </CommandList>
            {/* Links and buttons stand outside the list, which may only hold results. */}
            {/* Only a slow connection gets to see this. */}
            {index.state === 'loading' && (
              <p className="min-h-40 animate-in p-5 text-muted-foreground delay-500 fill-mode-both fade-in">
                Loading the search…
              </p>
            )}
            {index.state === 'failed' && (
              <div role="alert" className="flex flex-col items-start gap-3 p-5">
                <p>
                  The search could not load. Check your connection, or go to{' '}
                  <a
                    href={QUESTIONS_URL}
                    onClick={(event) => {
                      if (isForAnotherTab(event)) return
                      event.preventDefault()
                      leaveFor(QUESTIONS_URL)
                    }}
                    className={TEXT_LINK_CLASS}
                  >
                    all questions
                  </a>
                  .
                </p>
                <Button
                  variant="outline"
                  onClick={() => {
                    // This button goes away now, and the field is where a person goes on.
                    panel.current?.querySelector('input')?.focus()
                    void load()
                  }}
                >
                  Try again
                </Button>
              </div>
            )}
            {index.state === 'ready' && count === 0 && (
              <div className="min-h-40 space-y-2 p-5">
                <p>
                  Nothing for “{query.trim()}”. Try another word, or look
                  through{' '}
                  <a
                    href={QUESTIONS_URL}
                    onClick={(event) => {
                      if (isForAnotherTab(event)) return
                      event.preventDefault()
                      leaveFor(QUESTIONS_URL)
                    }}
                    className={TEXT_LINK_CLASS}
                  >
                    all questions
                  </a>
                  .
                </p>
                <p className="text-muted-foreground">
                  Is something missing here?{' '}
                  <a href="/help/report-a-problem" className={TEXT_LINK_CLASS}>
                    Tell us
                  </a>
                  .
                </p>
              </div>
            )}
            <div className="flex items-center gap-4 border-t px-4 py-3 type-small text-muted-foreground">
              <p className="flex items-center gap-4 pointer-coarse:hidden">
                <span className={cn(count === 0 && 'hidden')}>
                  <Keys>↑</Keys> <Keys>↓</Keys> choose
                </span>
                <span className={cn(count === 0 && 'hidden')}>
                  <Keys>Enter</Keys> open
                </span>
                <span>
                  <Keys>esc</Keys> close
                </span>
              </p>
              <p role="status" className="ml-auto tabular-nums">
                {index.state === 'ready' && query.trim()
                  ? count < total
                    ? `The best ${count} of ${total} results`
                    : `${count} ${count === 1 ? 'result' : 'results'}`
                  : ''}
              </p>
            </div>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  )
}
