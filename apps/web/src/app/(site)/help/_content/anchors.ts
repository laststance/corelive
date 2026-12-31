import type { ReferenceEntry } from './types'

/**
 * The address of the list of parts on a long article, for the way back from a part.
 *
 * It stands here and not beside `PartList`, because a page on the server gets no value from a module
 * for the browser.
 */
export const PART_LIST_ID = 'parts'

/**
 * Makes the address part for a name, such as a row of a reference page.
 * @param words - One or more names; a page joins the group and the entry, so that both stay unique.
 * @returns Lower-case letters and digits with hyphens between them.
 * @example anchorFor('Shortcuts & Sound', 'Toggle shortcut') // => 'shortcuts-sound-toggle-shortcut'
 */
export function anchorFor(...words: string[]): string {
  return words
    .join(' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Makes the address part of a row.
 * @param group - The title of the group it stands in.
 * @param entry - The row. A name without letters, such as `✕`, is replaced by the one for screen readers.
 * @example anchorOf('Around your writing', { name: '✕', covers: ['Close LiveEditor'] }) // => 'around-your-writing-close-liveeditor'
 */
export function anchorOf(
  group: string,
  { name, covers = [] }: Pick<ReferenceEntry, 'name' | 'covers'>,
): string {
  return anchorFor(group, /\p{L}/u.test(name) ? name : (covers[0] ?? name))
}
