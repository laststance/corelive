/**
 * Every place of the website where the name stands as a mark, or where a person reads a version.
 *
 * Each one has to say "Alpha". The places of the Mac app have the same list in
 * `apps/desktop/renderer/releaseStage.test.tsx`, and the releases in
 * `scripts/release-stage.test.ts`. ESLint finds a text that gets a version without the word.
 */
import { render, screen } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { AppSidebar } from '@/components/AppSidebar'
import { AuthFrame } from '@/components/auth/AuthFrame'
import { LoginShell } from '@/components/login-shell/LoginShell'
import { MessageCard } from '@/components/MessageCard'
import { SidebarProvider } from '@/components/ui/sidebar'

import { DownloadButton } from './(site)/_components/DownloadButton'
import { SiteHeader } from './(site)/_components/SiteHeader'
import { ReportMissing } from './(site)/help/_components/ReportMissing'
import SharedLinkPicture, { alt } from './(site)/opengraph-image'
import { metadata } from './(site)/page'
import GlobalError from './global-error'

vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: null, isLoaded: true, isSignedIn: false }),
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
  useSearchParams: () => new URLSearchParams(),
}))
// The picture is a drawing of elements, so its text can be read before it becomes a file.
vi.mock('next/og', () => ({
  ImageResponse: class {
    constructor(readonly drawing: ReactElement) {}
  },
}))
vi.mock('@/components/auth/ElectronOAuthButtons', () => ({
  ElectronOAuthButtons: () => null,
  useShowElectronOAuth: () => true,
}))
vi.mock('@/app/(account)/(main)/home/_components/Category', () => ({
  Category: () => null,
}))
vi.mock('@/app/(account)/(main)/home/_components/CategoryManageDialog', () => ({
  CategoryManageDialog: () => null,
}))
vi.mock('@/app/(account)/(main)/home/_components/CategoryNoticeLine', () => ({
  CategoryNoticeLine: () => null,
}))

const FILE = { name: 'CoreLive-0.37.0-arm64.dmg', url: '#', size: 128_000_000 }
const RELEASE = {
  version: '0.37.0',
  releasedAt: '2027-01-02T10:00:00.000Z',
  dmg: FILE,
  zip: FILE,
}

/** Draws the picture of a shared link as elements of a page. */
async function drawSharedPicture(): Promise<ReactNode> {
  const { drawing } = (await SharedLinkPicture()) as unknown as {
    drawing: ReactElement
  }
  return drawing
}

beforeEach(() => {
  // React warns about the document that the page for a failed website brings along.
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  // The page of the sign-in window shows its own look only in the Mac app.
  vi.stubGlobal('electronAPI', { oauth: {} })
  // On any other device the download button gives an address and no version.
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36',
  )
  return (): void => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

// Value: protects=whoever sees the name knows that CoreLive is an alpha; fails_when=a mark stands without the word, says it twice, or joins both words; no_claim=the look of the word, which QA checks.
test.each<[string, () => ReactNode | Promise<ReactNode>]>([
  ['the header of the website', () => <SiteHeader />],
  ['the header of an error page', () => <SiteHeader isSignedIn />],
  [
    'the sign-in and sign-up pages',
    () => <AuthFrame flow="sign-in">{null}</AuthFrame>,
  ],
  [
    'the browser pages of the Mac app’s sign-in',
    () => (
      <MessageCard title="You are signed in" product="CoreLive">
        {null}
      </MessageCard>
    ),
  ],
  ['the sign-in window', () => <LoginShell />],
  [
    'the sidebar of the Dashboard',
    () => (
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>
    ),
  ],
  [
    'the page for a failed website',
    () => <GlobalError error={new Error('boom')} retry={() => undefined} />,
  ],
  ['the picture of a shared link', drawSharedPicture],
])('%s says "CoreLive Alpha" once', async (_place, draw) => {
  // Act
  render(<>{await draw()}</>)

  // Assert
  expect(
    screen.getAllByText((_, element) =>
      /^CoreLive\s*Alpha$/.test(element?.textContent ?? ''),
    )[0],
  ).toBeVisible()
  expect(document.body.textContent?.match(/Alpha/g)).toHaveLength(1)
})

test('a screen reader hears the name and the word as the two words of one link', () => {
  // Act
  render(<SiteHeader />)

  // Assert
  expect(screen.getByRole('link', { name: 'CoreLive Alpha' })).toBeVisible()
})

test('the tab of the start page and the words for a shared picture name the stage', () => {
  expect(metadata.title).toEqual({
    absolute: 'CoreLive Alpha, the done notepad for Mac',
  })
  expect(alt).toMatch(/^CoreLive Alpha, the done notepad for Mac\./)
})

// Value: protects=whoever reads a version knows that it is an alpha; fails_when=a version stands without the word; no_claim=the answers of the download page, which its own test has.
test.each([
  [
    'below the download button',
    <DownloadButton release={RELEASE} />,
    'Version 0.37.0 Alpha, 128 MB',
  ],
  [
    'at the end of a help page',
    <ReportMissing />,
    /^These pages are for CoreLive 0\.37\.0 Alpha and later\./,
  ],
])('a version %s has the stage behind it', (_place, page, text) => {
  // Act
  render(page)

  // Assert
  expect(screen.getByText(text)).toBeVisible()
})
