import { afterEach, expect, test, vi } from 'vitest'

import { getReleaseForPage } from './latestMacRelease'

/** GitHub during an outage. */
function stubFailingGitHub(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('Service unavailable', { status: 503 })),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

test('an outage of GitHub does not replace a good page, because the refresh fails', async () => {
  // Arrange
  stubFailingGitHub()
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('NEXT_PHASE', 'phase-production-server')

  // Act / Assert
  await expect(getReleaseForPage()).rejects.toThrow(
    'GitHub did not give the newest release of CoreLive',
  )
})

test('an outage of GitHub does not stop a build of the website', async () => {
  // Arrange
  stubFailingGitHub()
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('NEXT_PHASE', 'phase-production-build')

  // Act / Assert
  await expect(getReleaseForPage()).resolves.toBeNull()
})
