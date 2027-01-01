/** Recognizes a page or a part of it that did not arrive, as far as the browser tells.
 * The browser does not tell why: the connection was lost, or the server refused a script, as an old tab meets it after
 * an update. Both kinds of error pages use it, and it imports nothing, so that `global-error.tsx` can.
 * @example isMissingPart(new TypeError('Failed to fetch')) // => true
 */
export function isMissingPart(error: Error): boolean {
  return (
    error.name === 'ChunkLoadError' ||
    /failed to fetch|load failed|networkerror|loading chunk|\bload chunk/i.test(
      error.message,
    )
  )
}
