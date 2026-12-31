/** Keys of the keyboard inside a text or a row. @example <Keys>⌘ Enter</Keys> */
export function Keys({ children }: { children: string }) {
  return (
    <kbd className="whitespace-nowrap rounded-sm border bg-muted px-1.5 py-0.5 font-sans text-[0.875em] font-medium text-foreground">
      {children}
    </kbd>
  )
}
