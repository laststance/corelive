import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { X } from 'lucide-react'
import { useRef, useState } from 'react'

/** How long the typing has to rest before the lines are read, because each read goes over the whole history. */
const SEARCH_REST_MS = 250

/**
 * The search field above the finished lines of Details.
 *
 * {@link NativeDetails} shows it above every list that has a line. It finds the words of a line and its category.
 * @param onType - Hears each change at once: the result of an action beside it would read as one of the search.
 * @param onSearch - Gets the text a moment after the last letter.
 * @example <SearchLines request={0} onType={dismiss} onSearch={(text) => setSearch(text)} />
 */
export function SearchLines({
  request,
  onType,
  onSearch,
}: {
  /** Changes with each press of Command+F, which leads here. */
  request: number
  onType: () => void
  onSearch: (text: string) => void
}) {
  const [text, setText] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useCycleEffect(() => {
    if (request === 0) return
    field.current?.focus()
    field.current?.select()
  }, [request])
  useCycleEffect(() => {
    const timer = setTimeout(() => onSearch(text.trim()), SEARCH_REST_MS)
    return (): void => clearTimeout(timer)
  }, [text, onSearch])
  return (
    <div className="relative">
      <input
        ref={field}
        type="search"
        aria-label="Search finished lines"
        placeholder="Search finished lines"
        value={text}
        maxLength={255}
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value)
          onType()
        }}
        onKeyDown={(event) => {
          // The first Escape empties the field; only the next one closes Details.
          if (event.key !== 'Escape' || text === '') return
          event.preventDefault()
          event.stopPropagation()
          setText('')
          onType()
        }}
        className="block h-9 w-full rounded-md border border-control-border bg-background pr-9 pl-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {text !== '' && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Clear search"
          title="Clear search"
          className="absolute top-1/2 right-1 size-7 -translate-y-1/2"
          onClick={() => {
            setText('')
            onType()
            field.current?.focus()
          }}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
