'use client'

import { Search } from 'lucide-react'
import { Fragment, useMemo, useRef, useState } from 'react'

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

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { findHelp, wordsOf } from '../_content/findHelp'
import type { SearchEntry } from '../_content/searchHelp'

import { Keys } from './Keys'

const INDEX_URL = '/help/search.json'

/** What stands in the list before a person types: the questions of a first day. */
const FIRST_QUESTIONS = [
  '/help/first-line',
  '/help/undo',
  '/help/open-from-any-app',
  '/help/where-is-my-writing',
  '/help/window-is-gone',
]

type Index =
  | { state: 'none' | 'loading' | 'failed' }
  | { state: 'ready'; entries: SearchEntry[] }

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
 * @param className - Size of the button that looks like a field.
 * @example <HelpSearch className="h-12 max-w-xl" />
 */
export function HelpSearch({ className }: { className?: string }) {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<Index>({ state: 'none' })
  /** The result that Enter opens; a new query starts at the first one again. */
  const [chosen, setChosen] = useState('')
  /** The address of the chosen result, until the browser opens it. */
  const leavingFor = useRef<string | null>(null)
  /** What had the focus before, also when ⌘K opened the search from a link. */
  const opener = useRef<Element | null>(null)

  const load = async (): Promise<void> => {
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
    }
  }
  const open = (): void => {
    // ⌘K in the open search must not make its own field the place to return to.
    if (isOpen) return
    opener.current = document.activeElement
    setIsOpen(true)
    if (index.state === 'none' || index.state === 'failed') void load()
  }

  /** Every way out forgets the word, so that the next search starts empty. */
  const close = (): void => {
    setIsOpen(false)
    setQuery('')
    setChosen('')
  }

  useCycleEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey))
        return
      event.preventDefault()
      open()
    }
    window.addEventListener('keydown', onKeyDown)
    return (): void => window.removeEventListener('keydown', onKeyDown)
  })

  const words = wordsOf(query)
  const groups = useMemo(() => {
    if (index.state !== 'ready') return []
    if (query.trim()) return findHelp(index.entries, query)
    return [
      {
        group: 'Try one of these',
        entries: FIRST_QUESTIONS.flatMap(
          (href) => index.entries.find((entry) => entry.href === href) ?? [],
        ),
      },
    ]
  }, [index, query])
  const count = groups.reduce((sum, { entries }) => sum + entries.length, 0)
  const first = groups[0]?.entries[0]?.href ?? ''

  /** The browser itself opens the address, so that a row on this or another page gets the focus. */
  const leaveFor = (href: string): void => {
    leavingFor.current = href
    close()
    // A row of this page can only take the focus after the dialog has let it go.
    if (href.split('#')[0] !== window.location.pathname)
      window.location.assign(href)
  }

  return (
    <>
      <Button
        variant="outline"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={open}
        // A moment before the press, so that the first letter already finds something.
        onPointerEnter={() => void (index.state === 'none' && load())}
        onFocus={() => void (index.state === 'none' && load())}
        className={cn(
          'noscript:hidden h-10 w-full justify-start gap-2 px-3 font-normal text-muted-foreground',
          className,
        )}
      >
        <Search aria-hidden="true" />
        Search the help
        <span aria-hidden="true" className="ml-auto max-sm:hidden">
          <Keys>⌘K</Keys>
        </span>
      </Button>
      <Dialog open={isOpen} onOpenChange={(next) => (next ? open() : close())}>
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const href = leavingFor.current
            leavingFor.current = null
            // The place that opens takes the focus, not the button behind the dialog.
            if (href?.split('#')[0] === window.location.pathname)
              window.location.assign(href)
            else if (href === null && opener.current instanceof HTMLElement)
              opener.current.focus()
          }}
          className="top-[10vh] max-h-[80vh] translate-y-0 gap-0 overflow-hidden p-0 max-sm:top-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0 sm:max-w-2xl"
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
            className="**:data-[slot=command-input-wrapper]:h-14 **:data-[slot=command-input-wrapper]:gap-3 **:data-[slot=command-input-wrapper]:px-4 min-h-0"
          >
            <div className="**:data-[slot=command-input-wrapper]:flex-1 **:data-[slot=command-input-wrapper]:border-b-0 flex items-center border-b">
              <CommandInput
                value={query}
                onValueChange={(next) => {
                  setQuery(next)
                  setChosen('')
                }}
                placeholder="Search questions, settings, keys and tools"
                className="text-base"
              />
              <Button
                variant="ghost"
                size="sm"
                className="mr-2 sm:hidden"
                onClick={close}
              >
                Close
              </Button>
            </div>
            <CommandList className="max-h-none min-h-40 flex-1 scroll-py-2 p-2">
              {groups.map(({ group, entries }) => (
                <CommandGroup
                  key={group}
                  heading={group}
                  className="**:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:py-2 p-0 pb-2"
                >
                  {entries.map(({ href, title, detail }) => (
                    <CommandItem
                      key={href}
                      value={href}
                      onSelect={() => leaveFor(href)}
                      className="flex-col items-start gap-0.5 px-3 py-2"
                    >
                      <span className="type-body text-foreground">
                        <Marked text={title} words={words} />
                      </span>
                      <span className="type-small line-clamp-2 text-muted-foreground">
                        <Marked text={detail} words={words} />
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
              {/* Only a slow connection gets to see this. */}
              {index.state === 'loading' && (
                <p className="fade-in animate-in fill-mode-both p-4 text-muted-foreground delay-500">
                  Loading the search…
                </p>
              )}
              {index.state === 'failed' && (
                <div
                  role="alert"
                  className="flex flex-col items-start gap-3 p-4"
                >
                  <p>
                    The search could not load. Check your connection, or go to{' '}
                    <a href="/help#questions" className={TEXT_LINK_CLASS}>
                      all questions
                    </a>
                    .
                  </p>
                  <Button variant="outline" onClick={() => void load()}>
                    Try again
                  </Button>
                </div>
              )}
              {index.state === 'ready' && count === 0 && (
                <div className="space-y-2 p-4">
                  <p>
                    Nothing for “{query.trim()}”. Try another word, or look
                    through{' '}
                    <a href="/help#questions" className={TEXT_LINK_CLASS}>
                      all questions
                    </a>
                    .
                  </p>
                  <p className="text-muted-foreground">
                    Is something missing here?{' '}
                    <a
                      href="https://github.com/laststance/corelive/issues"
                      className={TEXT_LINK_CLASS}
                    >
                      Tell us
                    </a>
                    .
                  </p>
                </div>
              )}
            </CommandList>
            <p className="type-small pointer-coarse:hidden flex items-center gap-4 border-t px-4 py-3 text-muted-foreground">
              <span>
                <Keys>↑</Keys> <Keys>↓</Keys> choose
              </span>
              <span>
                <Keys>Enter</Keys> open
              </span>
              <span>
                <Keys>esc</Keys> close
              </span>
            </p>
          </Command>
          <p role="status" className="sr-only">
            {index.state === 'ready' && query.trim()
              ? `${count} ${count === 1 ? 'result' : 'results'}`
              : ''}
          </p>
        </DialogContent>
      </Dialog>
    </>
  )
}
