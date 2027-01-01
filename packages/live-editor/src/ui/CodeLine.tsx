'use client'

import { Check, Copy } from 'lucide-react'
import { Fragment, useState } from 'react'

import { cn } from '../cn'
import { useCycleEffect } from '../hooks/use-cycle-effect'
import { useMounted } from '../hooks/use-mounted'

import { Button } from './button'
import { splitAtBreaks } from './splitAtBreaks'

/** After this, the button says "Copy" again, so that two of them do not both say "Copied". */
const COPIED_MS = 3000

const copyInBrowser = async (text: string): Promise<void> =>
  navigator.clipboard.writeText(text)

/**
 * A command or a folder that a person takes along, with a button that copies it.
 *
 * The public pages and Settings ▸ Connections use it. It breaks after a space or a slash and never
 * inside a word, because a person may type it. Lines and spaces at their start stay as they are.
 * @param children - The text that the button copies, letter by letter.
 * @param label - What the button copies, for a screen reader: "Copy the command".
 * @param copy - How to copy where the clipboard of the browser is closed, as in the Mac app.
 * @param refusal - What to do by hand when copying failed.
 * @example <CodeLine label="Copy the folder">~/Library</CodeLine>
 */
export function CodeLine({
  children,
  label,
  copy = copyInBrowser,
  refusal = 'The browser did not allow it. Select the text and copy it.',
}: {
  children: string
  label: string
  copy?: (text: string) => Promise<unknown>
  refusal?: string
}) {
  const isScripted = useMounted()
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)

  useCycleEffect(() => {
    if (result !== 'copied') return
    const timer = setTimeout(() => setResult(null), COPIED_MS)
    return (): void => clearTimeout(timer)
  }, [result])

  /** Copies the text, or says how to do it by hand when that is refused. */
  const press = async (): Promise<void> => {
    // A screen reader says the same answer again only after it was gone.
    setResult(null)
    try {
      await copy(children)
      setResult('copied')
    } catch {
      setResult('failed')
    }
  }

  return (
    // The Mac app lets nobody select its labels, and this text only when the button could not copy it.
    <div className="mt-2" data-copy-failed={result === 'failed' || undefined}>
      <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-1.5 pl-3 text-foreground">
        <code className="min-w-0 flex-1 self-center py-1 type-data leading-5">
          {(children.match(/[^\n]*\n|[^\n]+$/g) ?? []).map((line, index) => {
            const start = line.length - line.trimStart().length
            return (
              // A line that is too long goes on below its own start, and not at the left edge.
              // Safari breaks at <wbr> only where text may wrap, so the row says pre-wrap and the parts say pre.
              <span
                key={index}
                className="block whitespace-pre-wrap"
                style={{ paddingLeft: `${start}ch`, textIndent: `-${start}ch` }}
              >
                {splitAtBreaks(line).map((part, partIndex) => (
                  <Fragment key={partIndex}>
                    <wbr />
                    <span className="whitespace-pre">{part}</span>
                  </Fragment>
                ))}
              </span>
            )
          })}
        </code>
        <Button
          variant="ghost"
          aria-label={label}
          onClick={press}
          className={cn('shrink-0 px-2.5', !isScripted && 'invisible')}
        >
          {result === 'copied' ? <Check /> : <Copy />}
          {/* Both words take the same room, so nothing moves. */}
          <span className="min-w-[6ch] text-left">
            {result === 'copied' ? 'Copied' : 'Copy'}
          </span>
        </Button>
      </div>
      <p role="status" className="type-small text-muted-foreground">
        {result === 'copied' && <span className="sr-only">Copied.</span>}
        {result === 'failed' && refusal}
      </p>
    </div>
  )
}
