import type { ElectronAPI } from '@corelive/desktop-contract/electron-api'

/**
 * Plays the preload of the Mac app's sign-in window, so `?view=sign-in-window` shows each of its states.
 * `main.tsx` calls it before the first render. `mac=off` leaves a plain browser tab, `mac=old` leaves out
 * the sign-in bridge like an old installation, `sign-in=fail` answers the button with an error, and
 * `editor=fail` cannot open LiveEditor.
 * @example installSignInWindow(new URLSearchParams('sign-in=fail'))
 */
export function installSignInWindow(parameters: URLSearchParams): void {
  if (parameters.get('mac') === 'off') return
  const oauth = {
    start: async () =>
      parameters.get('sign-in') === 'fail'
        ? { success: false, error: 'The browser could not be opened.' }
        : { success: true },
    onError: () => () => undefined,
  }
  const liveEditor = {
    show: async (): Promise<void> => {
      if (parameters.get('editor') === 'fail') throw new Error('Not ready')
    },
  }
  // Only the two bridges that the window reads; the real preload has many more.
  const bridge: unknown = {
    liveEditor,
    ...(parameters.get('mac') === 'old' ? {} : { oauth }),
  }
  window.electronAPI = bridge as ElectronAPI
}
