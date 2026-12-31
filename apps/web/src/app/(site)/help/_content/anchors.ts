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
