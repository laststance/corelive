import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { expect, test, vi } from 'vitest'

import { SiteHeader } from './(site)/_components/SiteHeader'
import DownloadPage from './(site)/download/page'
import SharedLinkPicture, { alt } from './(site)/opengraph-image'
import { metadata } from './(site)/page'
import GlobalError from './global-error'

// What the file exports once somebody empties its constant.
vi.mock('@corelive/desktop-contract/release-stage', () => ({
  RELEASE_STAGE: '',
  RELEASE_STAGE_NOTE: '',
  withStage: (text: string) => text,
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/download' }))
vi.mock('next/og', () => ({
  ImageResponse: class {
    constructor(readonly drawing: ReactElement) {}
  },
}))

// Value: protects=the way out of the alpha; fails_when=a page keeps the word, its sentence or its link after the constant is empty; no_claim=the article of the help, the README and the title of the DMG, which change by hand.
test('once CoreLive is no alpha any more, no page says so', async () => {
  // Arrange
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 503 })),
  )
  const { drawing } = (await SharedLinkPicture()) as unknown as {
    drawing: ReactElement
  }

  // Act
  render(
    <>
      <SiteHeader />
      {await DownloadPage()}
      {drawing}
      <GlobalError error={new Error('boom')} retry={() => undefined} />
    </>,
  )

  // Assert
  expect(screen.getAllByText('CoreLive').length).toBeGreaterThan(2)
  expect(screen.queryByText(/alpha/i)).toBeNull()
  expect(metadata.title).toEqual({
    absolute: 'CoreLive, the done notepad for Mac',
  })
  expect(alt).toMatch(/^CoreLive, the done notepad for Mac\./)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
