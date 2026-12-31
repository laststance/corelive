'use client'

import { Check, Copy } from 'lucide-react'
import { Fragment, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useMounted } from '@/hooks/use-mounted'
import { cn } from '@/lib/utils'

import { splitAtBreaks } from './splitAtBreaks'

/**
 * A command or a folder that a visitor takes along, with a button that copies it.
 *
 * It breaks after a space or a slash and never inside a word, because a person may type it. Lines
 * and spaces at their start stay as they are, so it can hold a part of a settings file too.
 * @param children - The text that the button copies, letter by letter.
 * @param label - What the button copies, for a screen reader: "Copy the command".
 * @example <CodeLine label="Copy the folder">~/Library</CodeLine>
 */
export function CodeLine({
  children,
  label,
}: {
  children: string
  label: string
}) {
  const isScripted = useMounted()
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)

  /** Copies the text, or says how to do it by hand when the browser refuses. */
  const copy = async (): Promise<void> => {
    // A screen reader says the same answer again only after it was gone.
    setResult(null)
    try {
      await navigator.clipboard.writeText(children)
      setResult('copied')
    } catch {
      setResult('failed')
    }
  }

  return (
    <div className="mt-2">
      <div className="bg-muted/40 flex items-start gap-2 rounded-lg border p-1.5 pl-3 text-foreground">
        <code className="type-data min-w-0 flex-1 self-center py-1 leading-5">
          {(children.match(/[^\n]+\n?/g) ?? []).map((line, index) => {
            const start = line.length - line.trimStart().length
            return (
              // A line that is too long goes on below its own start, and not at the left edge.
              <span
                key={index}
                className="block whitespace-pre"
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
          onClick={copy}
          className={cn('shrink-0 px-2.5', !isScripted && 'invisible')}
        >
          {result === 'copied' ? <Check /> : <Copy />}
          Copy
        </Button>
      </div>
      <p role="status" className="type-small text-muted-foreground">
        {result === 'copied' && 'Copied.'}
        {result === 'failed' &&
          'The browser did not allow it. Select the text and copy it.'}
      </p>
    </div>
  )
}
