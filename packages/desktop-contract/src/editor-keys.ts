/**
 * The keys of LiveEditor, in the order in which somebody needs them.
 *
 * ⋯ in LiveEditor shows them, and Help ▸ Keyboard Shortcuts lists them before the other keys of the menu bar, so
 * both say the same. The key that shows and hides LiveEditor is missing: each person can choose another one.
 */
export const EDITOR_KEYS = [
  { label: 'Finish the line', accelerator: 'CmdOrCtrl+Return' },
  { label: 'Undo', accelerator: 'CmdOrCtrl+Z' },
  { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z' },
  { label: 'Details', accelerator: 'CmdOrCtrl+D' },
  { label: 'Search finished lines', accelerator: 'CmdOrCtrl+F' },
  { label: 'Your year', accelerator: 'CmdOrCtrl+Y' },
] as const
