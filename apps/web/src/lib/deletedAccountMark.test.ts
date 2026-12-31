import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
  localStorage.clear()
})

/** Loads the module as a tab of its own, which shares cookies and storage with the others. */
async function openTab() {
  vi.resetModules()
  return import('./deletedAccountMark')
}

// Value: protects=the lines of a deleted account in a tab that was loading and heard nothing; fails_when=one refusal of the browser hides the deletion from it; no_claim=a browser that refuses both, where nobody can sign in.
test.each([
  { browser: 'keeps everything', refuses: null },
  { browser: 'refuses the cookie', refuses: 'cookie' },
  { browser: 'has a full storage', refuses: 'storage' },
])(
  'another tab knows of a deleted account in a browser that $browser',
  async ({ refuses }) => {
    // Arrange
    if (refuses === 'cookie')
      vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
    if (refuses === 'storage')
      vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError')
      })
    const thisTab = await openTab()
    const otherTab = await openTab()

    // Act
    thisTab.markAccountDeleted('user_ada')

    // Assert
    expect(otherTab.isAccountMarkedDeleted('user_ada')).toBe(true)
    expect(otherTab.isAccountMarkedDeleted('user_grace')).toBe(false)
  },
)
