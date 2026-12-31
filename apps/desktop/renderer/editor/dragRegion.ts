import type { CSSProperties } from 'react'

// `WebkitAppRegion` is an Electron-only CSS property not declared on the
// React/TS DOM types, so the cast lives in this one place.
/** Moves the window with the pointer. LiveEditor has no frame, so its top row has to do this. */
export const DRAG_REGION_STYLE = { WebkitAppRegion: 'drag' } as CSSProperties
/** Keeps a control inside a drag region usable. */
export const NO_DRAG_REGION_STYLE = {
  WebkitAppRegion: 'no-drag',
} as CSSProperties
