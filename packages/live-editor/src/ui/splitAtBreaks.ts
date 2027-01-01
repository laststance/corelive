/**
 * Splits a command or a path where a new line may begin: after a space, and after a slash inside a path.
 *
 * `CodeLine` and the rows of Settings ▸ Connections put a `<wbr>` between the parts. A word is never cut, and
 * neither is a slash or `~/` at the start, because `/` alone at the end of a line looks like an address.
 * @param text - A command, a folder or an address.
 * @returns The parts in order; joined, they are the text again.
 * @example splitAtBreaks('open /Applications/CoreLive.app') // => ['open ', '/Applications/', 'CoreLive.app']
 */
export function splitAtBreaks(text: string): string[] {
  return text.split(/(?<= )(?! )|(?<=[^\s"'(~]\/)(?!\/)/)
}
