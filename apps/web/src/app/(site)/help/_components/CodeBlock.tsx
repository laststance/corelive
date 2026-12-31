'use client'

import { Check, Copy } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { cn } from '@/lib/utils'

import { BreakablePath } from './InlineText'

/** How long the button says that it copied, before it can say so again. */
const COPIED_FOR_MS = 2000

/**
 * Text to paste somewhere else, with a button that copies it.
 *
 * Steps of an article use it for commands, addresses and folders. All of the text is visible and
 * can be selected, so it works without scripts too.
 * @param label - For which program the text is, when a step has more than one.
 * @param text - What the button copies.
 * @example <CodeBlock label="Codex" text="codex mcp add corelive" />
 */
export function CodeBlock({ label, text }: { label?: string; text: string }) {
  const labelId = useId()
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
  const button = (
    <Button
      variant="ghost"
      size="sm"
      className="noscript:hidden shrink-0"
      aria-describedby={label ? labelId : undefined}
      onClick={() => void copy()}
    >
      {state === 'copied' ? <Check /> : <Copy />}
      {state === 'copied' ? 'Copied' : 'Copy'}
    </Button>
  )

  return (
    <div className="overflow-hidden rounded-lg border">
      {label && (
        <div className="flex min-h-11 items-center justify-between gap-4 border-b py-1 pl-4 pr-1">
          <p id={labelId} className="type-small font-medium">
            {label}
          </p>
          {button}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 pr-1">
        <pre
          className={cn(
            'type-data min-w-0 whitespace-pre-wrap break-words px-4 leading-6',
            label ? 'py-4' : 'py-2.5',
          )}
        >
          <BreakablePath path={text} />
        </pre>
        {!label && button}
      </div>
      <p role="status" className="sr-only">
        {state === 'copied' ? `${label ? `${label}: ` : ''}Copied.` : ''}
      </p>
      {state === 'refused' && (
        <p role="alert" className="type-small border-t px-4 py-2">
          The browser did not allow it. Select the text and press ⌘C.
        </p>
      )}
    </div>
  )
}
