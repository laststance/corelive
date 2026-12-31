/** A link inside a sentence of the public pages: underlined, with the focus ring of DESIGN.md. */
export const TEXT_LINK_CLASS =
  'rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring'

/** A link that stands alone, or at the end of a short text. A finger gets the 44 px of DESIGN.md. */
export const STANDALONE_LINK_CLASS = `${TEXT_LINK_CLASS} pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center`
