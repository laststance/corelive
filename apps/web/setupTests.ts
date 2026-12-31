import '@testing-library/jest-dom/vitest'
import { Storage as HappyDomStorage } from 'happy-dom'
import { afterEach } from 'vitest'

const BROWSER_STORAGE_PROPERTIES = ['localStorage', 'sessionStorage'] as const

/**
 * Ensures Vitest workers use Happy DOM storage when Node exposes a disabled
 * experimental storage global that shadows the browser-like implementation.
 * @param propertyName Browser storage slot to install on `window` and `globalThis`.
 * @returns Nothing; mutates the shared test globals before test files run.
 * @example installBrowserStorage('localStorage')
 */
function installBrowserStorage(
  propertyName: (typeof BROWSER_STORAGE_PROPERTIES)[number],
): void {
  const storage = new HappyDomStorage()

  Object.defineProperty(window, propertyName, {
    configurable: true,
    enumerable: true,
    value: storage,
    writable: true,
  })
  Object.defineProperty(globalThis, propertyName, {
    configurable: true,
    enumerable: true,
    value: storage,
    writable: true,
  })
}

for (const propertyName of BROWSER_STORAGE_PROPERTIES) {
  // Node-only test files still load setupFiles, but they do not have a window.
  if (typeof window !== 'undefined') {
    // Node 24 can expose storage as an unavailable experimental global.
    installBrowserStorage(propertyName)
  }
}

// Happy DOM lacks Web Locks; this owned platform fixture serializes request callbacks like Chromium.
const testLockQueues = new Map<string, Promise<unknown>>()
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    request: async (name: string, callback: () => unknown) => {
      const previous = testLockQueues.get(name) ?? Promise.resolve()
      const current = previous.catch(() => {}).then(callback)
      testLockQueues.set(name, current)
      try {
        return await current
      } finally {
        if (testLockQueues.get(name) === current) testLockQueues.delete(name)
      }
    },
  },
})

// A cookie that one test leaves must not reach the next one in the same file.
afterEach(() => {
  if (typeof document === 'undefined') return
  for (const cookie of document.cookie.split('; ')) {
    const [name] = cookie.split('=')
    const past = new Date(0).toUTCString()
    const ended = [`${name}=`, 'path=/', `expires=${past}`]
    document.cookie = ended.join('; ')
  }
})
