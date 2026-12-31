'use client'

import { Check, Copy } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'

/** How long the button says that it copied, before it can say so again. */
const COPIED_FOR_MS = 2000

/**
 * Text to paste into Terminal or a settings file, with a button that copies it.
 *
 * The article about AI agents uses it. The text can also be selected, so it works without scripts.
 * @param label - For which program the text is.
 * @param text - What the button copies.
 * @example <CodeBlock label="Codex" text="codex mcp add corelive" />
 */
export function CodeBlock({ label, text }: { label: string; text: string }) {
  const titleId = useId()
  const [state, setState] = useState<'ready' | 'copied' | 'refused'>('ready')

  useCycleEffect(() => {
    if (state !== 'copied') return undefined
    const timer = setTimeout(() => setState('ready'), COPIED_FOR_MS)
    return (): void => clearTimeout(timer)
  }, [state])

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('refused')
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex min-h-11 items-center justify-between gap-4 border-b py-1 pl-4 pr-1">
        <h3 id={titleId} className="type-small font-medium">
          {label}
        </h3>
        <Button
          variant="ghost"
          size="sm"
          className="noscript:hidden"
          aria-describedby={titleId}
          onClick={() => void copy()}
        >
          {state === 'copied' ? <Check /> : <Copy />}
          {state === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {/* A long command scrolls inside its box, and the keyboard can scroll it too. */}
      <pre
        tabIndex={0}
        role="region"
        aria-labelledby={titleId}
        className="type-data overflow-x-auto p-4 leading-6 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {text}
      </pre>
      <p role="status" className="sr-only">
        {state === 'copied' ? `${label}: copied.` : ''}
      </p>
      {state === 'refused' && (
        <p role="alert" className="type-small border-t px-4 py-2">
          The browser did not allow it. Select the text and press ⌘C.
        </p>
      )}
    </div>
  )
}
