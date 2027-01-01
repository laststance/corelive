/** Recognizes a page or a part of it that never arrived, as far as the browser tells.
 * Both kinds of error pages use it, and it imports nothing, so that `global-error.tsx` can.
 * @example isConnectionError(new TypeError('Failed to fetch')) // => true
 */
export function isConnectionError(error: Error): boolean {
  return (
    error.name === 'ChunkLoadError' ||
    /failed to fetch|load failed|networkerror|loading chunk|\bload chunk/i.test(
      error.message,
    )
  )
}
