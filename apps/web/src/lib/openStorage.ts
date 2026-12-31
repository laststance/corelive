/**
 * Opens the browser's localStorage. Reading it throws while a browser blocks all cookies and site data.
 * {@link QueryClientProvider} and {@link NeedsStorage} use it.
 * @returns The storage, or null when the browser denies it.
 * @example openStorage()?.removeItem('some-key')
 */
export function openStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
