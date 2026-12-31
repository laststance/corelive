/**
 * Draws the windows of other programs that a step of the help asks for: a folder in Finder, and the
 * questions of Safari and macOS.
 *
 * A picture of the real ones would show the Mac of the person who makes it. `scenes.ts` says what is
 * on each drawing, `help-pictures.ts` takes it like a window of CoreLive, and the line below it on
 * the page says that it is drawn.
 *
 * @module drawings
 */
import { readFileSync } from 'node:fs'

/** A folder or a file as Finder lists it. */
interface FolderRow {
  name: string
  isFile?: true
  /** The step is about this one, so it stands out from the others. */
  isMeant?: true
}

const APP_ICON = `data:image/png;base64,${readFileSync(
  new URL(
    '../../../web/src/app/(site)/_components/app-icon.png',
    import.meta.url,
  ),
).toString('base64')}`

const STYLES = `
  :root { color-scheme: light dark; --ink: #0a0a0a; --quiet: #6b6b6b; --paper: #fff; --line: #e5e5e5; --fill: #f0f0f0 }
  @media (prefers-color-scheme: dark) { :root { --ink: #fafafa; --quiet: #a3a3a3; --paper: #0a0a0a; --line: #2e2e2e; --fill: #262626 } }
  * { box-sizing: border-box; margin: 0 }
  body { background: var(--paper); color: var(--ink); font: 14px/1.45 -apple-system, system-ui, sans-serif }
  h1 { font-size: 14px; font-weight: 600 }`

/** Puts a drawing into an address, so that a page can open it like a window. */
const toUrl = (styles: string, content: string): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><meta charset="utf-8"><style>${STYLES}${styles}</style>${content}`,
  )}`

const FOLDER_SHAPE =
  '<path d="M2 5.5A1.5 1.5 0 0 1 3.5 4H8l2 2.5h6.5A1.5 1.5 0 0 1 18 8v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 15z"/>'
const FILE_SHAPE =
  '<path d="M5 2.5h6.5L15 6v11.5H5z"/><path d="M11.5 2.5V6H15"/>'

/**
 * Draws a folder as a list in Finder.
 * @param title - The name of the folder.
 * @param rows - What is in it, in the order of Finder.
 * @returns The address of the drawing.
 * @example drawFolder('CoreLive', [{ name: 'offline', isMeant: true }])
 */
export const drawFolder = (title: string, rows: readonly FolderRow[]): string =>
  toUrl(
    `
  header { border-bottom: 1px solid var(--line); padding: 11px 16px }
  ul { list-style: none; padding: 8px }
  li { align-items: center; border-radius: 6px; color: var(--quiet); display: flex; gap: 9px; height: 30px; padding: 0 10px }
  li.meant { background: var(--fill); color: var(--ink); font-weight: 600; margin: 3px 0 }
  svg { fill: none; height: 18px; stroke: currentColor; stroke-width: 1.3; width: 18px }`,
    `<header><h1>${title}</h1></header><ul role="listbox">${rows
      .map(
        ({ name, isFile, isMeant }) =>
          `<li role="option"${isMeant ? ' class="meant"' : ''}><svg viewBox="0 0 20 20">${isFile ? FILE_SHAPE : FOLDER_SHAPE}</svg><span>${name}</span></li>`,
      )
      .join('')}</ul>`,
  )

/**
 * Draws the window "About This Mac", with the two values that decide whether CoreLive runs.
 * @param rows - What the window says, as names and values.
 * @returns The address of the drawing.
 * @example drawAboutThisMac([['Chip', 'Apple M3'], ['macOS', 'Sequoia 15.5']])
 */
export const drawAboutThisMac = (
  rows: readonly (readonly [name: string, value: string])[],
): string =>
  toUrl(
    `
  body { padding: 20px 24px }
  h1 { font-size: 18px; margin-bottom: 14px; text-align: center }
  ul { list-style: none; padding: 0 }
  li { display: flex; gap: 14px; height: 30px; line-height: 30px }
  li span:first-child { font-weight: 600; text-align: right; width: 74px }
  li span:last-child { color: var(--quiet) }`,
    `<h1>MacBook Air</h1><ul role="listbox">${rows
      .map(
        ([name, value]) =>
          `<li role="option" aria-label="${name}"><span>${name}</span><span>${value}</span></li>`,
      )
      .join('')}</ul>`,
  )

/**
 * Draws a question with its buttons, the one to click at the end.
 * @param question - The words of Safari or macOS.
 * @param buttons - The names of the buttons.
 * @param hasIcon - macOS shows the icon of the app that it asks about.
 * @returns The address of the drawing.
 * @example drawQuestion('Do you want to allow downloads on “corelive.app”?', ['Cancel', 'Allow'])
 */
export const drawQuestion = (
  question: string,
  buttons: readonly string[],
  hasIcon = false,
): string =>
  toUrl(
    `
  body { padding: 18px 20px }
  main { align-items: flex-start; display: flex; gap: 14px }
  img { height: 44px; width: 44px }
  p { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px }
  button { background: var(--fill); border: 0; border-radius: 6px; color: var(--ink); font: inherit; padding: 5px 16px }
  button:last-child { background: var(--ink); color: var(--paper); font-weight: 600 }`,
    `<main>${hasIcon ? `<img src="${APP_ICON}" alt="">` : ''}<h1>${question}</h1></main><p>${buttons
      .map((name) => `<button type="button">${name}</button>`)
      .join('')}</p>`,
  )
