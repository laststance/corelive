import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { usePathname } from 'next/navigation'
import type * as Navigation from 'next/navigation'
import type { ReactElement } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import NotFound from '../../not-found'
import SiteLayout from '../layout'
import { CORELIVE_SENTENCE } from '../sentence'

import ArticlePage, {
  generateMetadata as describeArticle,
  generateStaticParams as listArticles,
} from './(pages)/[slug]/page'
import HelpPagesLayout from './(pages)/layout'
import ReferencePage, {
  generateMetadata as describeReference,
  generateStaticParams as listReferences,
} from './(pages)/reference/[slug]/page'
import AgentToolsPage from './(pages)/reference/agent-tools/page'
import KeysPage from './(pages)/reference/keys/page'
import { ARTICLES, helpAddresses, nameOfPage } from './_content'
import HelpPage from './page'
import { GET as getSearchData } from './search.json/route'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof Navigation>()),
  usePathname: vi.fn(() => '/help'),
}))

const visitArticle = async (slug: string): Promise<ReactElement> =>
  ArticlePage({ params: Promise.resolve({ slug }) })

const visitReference = async (slug: string): Promise<ReactElement> =>
  ReferencePage({ params: Promise.resolve({ slug }) })

/** Shows a page of the help at its address, with everything around it. */
function show(address: string, page: ReactElement): void {
  vi.mocked(usePathname).mockReturnValue(address)
  render(
    <SiteLayout>
      <HelpPagesLayout>{page}</HelpPagesLayout>
    </SiteLayout>,
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('the start page says what CoreLive is, and leads to the first line in three steps', () => {
  // Act
  render(<SiteLayout>{HelpPage()}</SiteLayout>)

  // Assert
  expect(screen.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible()
  expect(screen.getByText(CORELIVE_SENTENCE)).toBeVisible()
  const firstLine = screen.getByRole('region', { name: 'Your first line' })
  expect(
    within(firstLine)
      .getAllByRole('listitem')
      .map((step) => step.querySelector('p')?.textContent),
  ).toEqual([
    'Open CoreLive. If you do not have it yet, download it.',
    'Write one thing, for example: Water the plants.',
    'Press ⌘ Enter. The line is finished, and it stays.',
  ])
})

test('the start page has a link to every question and to every list of names', () => {
  // Act
  render(<SiteLayout>{HelpPage()}</SiteLayout>)

  // Assert
  const links = within(screen.getByRole('main'))
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'))
  const pages = helpAddresses().filter(
    (address) => address !== '/help' && !address.includes('#'),
  )
  expect(pages).toHaveLength(40)
  expect(links).toEqual(expect.arrayContaining(pages))
})

test('a visitor of any public page finds the help in the header and in the footer', () => {
  // Act
  render(
    <SiteLayout>
      <p>Any page</p>
    </SiteLayout>,
  )

  // Assert
  const [inHeader, inFooter] = screen.getAllByRole('link', { name: 'Help' })
  expect(
    within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
      name: 'Help',
    }),
  ).toBe(inHeader)
  expect(inHeader).toHaveAttribute('href', '/help')
  expect(inFooter).toHaveAttribute('href', '/help')
})

test('an article gives the answer in one sentence, then the steps, and then the way on', async () => {
  // Act
  show('/help/undo', await visitArticle('undo'))

  // Assert
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'How do I bring a finished line back?',
    }),
  ).toBeVisible()
  expect(screen.getByText(/There is no time limit\./).textContent).toBe(
    'Press Details, find the line, and press Undo below it. There is no time limit.',
  )
  const article = screen.getByRole('article')
  expect(within(article).getAllByRole('listitem')[0]).toHaveTextContent(
    'Press Details at the top of the window.',
  )
  // One picture for light and one for dark; the style sheet shows one of them.
  expect(
    within(article).getAllByRole('img', { name: /^Details with two finished/ }),
  ).toHaveLength(2)
  const further = within(article).getByRole('region', { name: 'Also useful' })
  expect(
    within(further).getByRole('link', { name: 'How do I finish a line?' }),
  ).toHaveAttribute('href', '/help/finish-a-line')
  expect(
    within(further).getByRole('link', {
      name: 'Undo, in LiveEditor',
    }),
  ).toHaveAttribute('href', '/help/reference/live-editor#details-undo')
})

// Value: protects=every article; fails_when=one cannot be drawn, has no answer, or has no way on; no_claim=whether
// the answers are right.
test.each(ARTICLES.map(({ slug, question }) => [slug, question]))(
  'the article %s opens with its question',
  async (slug, question) => {
    // Act
    show(`/help/${slug}`, await visitArticle(slug))

    // Assert
    expect(
      screen.getByRole('heading', { level: 1, name: question }),
    ).toBeVisible()
    const article = screen.getByRole('article')
    // Steps to follow, or titles of which one fits.
    expect(
      within(article).queryAllByRole('listitem').length +
        within(article).getAllByRole('heading', { level: 2 }).length,
    ).toBeGreaterThan(3)
    expect(
      within(
        within(article).getByRole('region', { name: 'Also useful' }),
      ).getAllByRole('link').length,
    ).toBeGreaterThan(0)
  },
)

test('the list of pages marks the page that is open, and the first link jumps past it', async () => {
  // Act
  show('/help/undo', await visitArticle('undo'))

  // Assert
  const [beside] = screen.getAllByRole('navigation', { name: 'Help pages' })
  const current = within(beside!).getByRole('link', {
    name: 'Bring a finished line back',
  })
  expect(current).toHaveAttribute('aria-current', 'page')
  expect(beside!.querySelectorAll('[aria-current]')).toHaveLength(1)
  const skip = screen.getByRole('link', { name: 'Skip to the text' })
  expect(document.querySelector(skip.getAttribute('href')!)).toContainElement(
    screen.getByRole('article'),
  )
})

test('a warning stands before the steps that need it', async () => {
  // Act
  show('/help/new-mac', await visitArticle('new-mac'))

  // Assert
  const warning = screen.getByRole('region', { name: 'Before you start' })
  expect(warning).toHaveTextContent(/export it first, or it is lost/)
  expect(
    warning.compareDocumentPosition(
      screen.getByRole('region', { name: 'Copy the folder' }),
    ),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

test('answers that do not follow each other have titles and no numbers', async () => {
  // Act
  show('/help/chrome-does-not-add', await visitArticle('chrome-does-not-add'))

  // Assert
  expect(
    screen.getByRole('heading', { level: 2, name: '“Open a web page first.”' }),
  ).toBeVisible()
  expect(
    within(screen.getByRole('article')).queryByRole('list', {
      name: 'Steps',
    }),
  ).toBeNull()
})

test('a page says the names of the keys whose signs it uses, and no others', async () => {
  // Act
  show('/help/open-from-any-app', await visitArticle('open-from-any-app'))

  // Assert
  expect(screen.getByText('⌥ is the Option key.')).toBeVisible()
  cleanup()

  // Act
  show('/help/free', await visitArticle('free'))

  // Assert
  expect(screen.queryByText(/is the .* key\.$/)).toBeNull()
})

test('the article about reports is where every other page leads, and does not lead to itself', async () => {
  // Act
  show('/help/undo', await visitArticle('undo'))

  // Assert
  expect(screen.getByRole('link', { name: 'Tell us' })).toHaveAttribute(
    'href',
    '/help/report-a-problem',
  )
  cleanup()

  // Act
  show('/help/report-a-problem', await visitArticle('report-a-problem'))

  // Assert
  expect(screen.queryByRole('link', { name: 'Tell us' })).toBeNull()
  expect(screen.getByRole('link', { name: 'the list' })).toHaveAttribute(
    'href',
    'https://github.com/laststance/corelive/issues',
  )
})

test('the settings page explains each setting with its choices and its first value', async () => {
  // Act
  show('/help/reference/mac-settings', await visitReference('mac-settings'))

  // Assert
  const row = document.getElementById('liveeditor-font')!
  expect(within(row).getByText('Font')).toBeVisible()
  expect(row).toHaveTextContent('Choices: Monospace, Sans-serif, Serif')
  expect(row).toHaveTextContent('At first: Sans-serif')
  const [parts] = screen.getAllByRole('navigation', { name: 'On this page' })
  const target = within(parts!)
    .getByRole('link', { name: /^Shortcuts & Sound/ })
    .getAttribute('href')!
  expect(document.querySelector(target)).toHaveTextContent('Shortcuts & Sound')
})

test('the menu page shows the keys beside the items', async () => {
  // Act
  show('/help/reference/menus', await visitReference('menus'))

  // Assert
  const row = document.getElementById('file-save-to-file')!
  expect(within(row).getByText('⌘S').tagName).toBe('KBD')
})

test('the tool page has an example request for each tool, and says which ones only read', () => {
  // Act
  show('/help/reference/agent-tools', AgentToolsPage())

  // Assert
  expect(screen.getByText(/ 18 of them only read\.$/)).toBeVisible()
  const read = document.getElementById('read_draft')!
  expect(read).toHaveTextContent('Only reads')
  expect(read).toHaveTextContent('“What is in my current note?”')
  expect(document.getElementById('sign_out')).not.toHaveTextContent(
    'Only reads',
  )
  expect(document.getElementById('edit_draft')).toHaveTextContent(
    'Careful: CoreLive keeps no copy of the old text.',
  )
  expect(screen.getAllByText('Example:')).toHaveLength(102)
})

test('the page of keys starts with the key that finishes a line', () => {
  // Act
  show('/help/reference/keys', KeysPage())

  // Assert
  const first = screen.getAllByRole('definition')[0]!
  expect(first).toHaveTextContent('Finishes the line you are in.')
  expect(first.previousElementSibling).toHaveTextContent('⌘ Enter')
})

test('an address without a page gives the 404 page with a search and a way back', async () => {
  // Act / Assert
  await expect(visitArticle('nothing')).rejects.toThrow(
    'NEXT_HTTP_ERROR_FALLBACK;404',
  )
  await expect(visitReference('nothing')).rejects.toThrow(
    'NEXT_HTTP_ERROR_FALLBACK;404',
  )
  render(<NotFound />)
  expect(
    screen.getByRole('heading', { name: 'This page is not there' }),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Search the help' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'the help' })).toHaveAttribute(
    'href',
    '/help',
  )
  expect(screen.getByRole('link', { name: /^Fix a problem/ })).toHaveAttribute(
    'href',
    '/help/window-is-gone',
  )
})

test('search engines get the question, the answer and one address for each page', async () => {
  // Act
  const article = await describeArticle({
    params: Promise.resolve({ slug: 'finish-a-line' }),
  })
  const reference = await describeReference({
    params: Promise.resolve({ slug: 'menus' }),
  })

  // Assert
  expect(article).toEqual({
    title: 'How do I finish a line?',
    description: 'Click in the line, and press ⌘ Enter.',
    alternates: { canonical: '/help/finish-a-line' },
  })
  expect(reference.alternates).toEqual({
    canonical: '/help/reference/menus',
  })
  expect(
    await describeArticle({ params: Promise.resolve({ slug: 'nothing' }) }),
  ).toEqual({})
  expect(
    await describeReference({ params: Promise.resolve({ slug: 'nothing' }) }),
  ).toEqual({})
  expect(listArticles()).toHaveLength(34)
  expect(listReferences()).toEqual([
    { slug: 'mac-settings' },
    { slug: 'live-editor' },
    { slug: 'menus' },
    { slug: 'dashboard' },
  ])
})

// Value: protects=results that lead somewhere; fails_when=a result has an address without a page or a row;
// no_claim=nothing beyond protects.
test('every result of the search leads to a page or a row that exists', async () => {
  // Act
  const entries = (await getSearchData().json()) as {
    href: string
    title: string
    detail: string
  }[]

  // Assert
  // 34 questions, 6 lists, 207 names of screens and menus, 102 tools and 14 keys.
  expect(entries).toHaveLength(363)
  expect(entries).toContainEqual(
    expect.objectContaining({
      href: '/help/reference/mac-settings#liveeditor-keep-on-top',
      title: 'Keep on top',
      detail: 'Keeps LiveEditor above the windows of other apps.',
    }),
  )
  expect(entries).toContainEqual(
    expect.objectContaining({
      href: '/help/reference/agent-tools#read_draft',
      title: 'Read a note',
    }),
  )
  const addresses = new Set(helpAddresses())
  expect(
    entries.map(({ href }) => href).filter((href) => !addresses.has(href)),
  ).toEqual([])
})

test('a link to a row says the name of the row and of its page', () => {
  // Act / Assert
  expect(nameOfPage('reference/mac-settings#appearance-palette')).toBe(
    'Palette, in Settings',
  )
  expect(nameOfPage('reference/agent-tools#read_draft')).toBe(
    'Read a note, in Tools for AI agents',
  )
})

test('a link to a page or a row that is gone is found before a visitor finds it', () => {
  // Act / Assert
  expect(() => nameOfPage('reference/gone')).toThrow(
    'The help has no page reference/gone.',
  )
  expect(() => nameOfPage('mac-settings')).toThrow(
    'The help has no page mac-settings.',
  )
  expect(() => nameOfPage('reference/menus#gone')).toThrow(
    'The help has no row reference/menus#gone.',
  )
})

// Value: protects=finding one of 102 rows; fails_when=the filter hides a row that fits, leaves an empty part, or does
// not say that nothing fits; no_claim=nothing beyond protects.
test('the filter of a long page leaves the rows with the word, and Show all brings the rest back', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/reference/agent-tools', AgentToolsPage())
  const field = screen.getByRole('searchbox', { name: 'Filter 102 tools' })

  // Act
  await user.type(field, 'skill tree')

  // Assert
  expect(document.getElementById('open_skill_tree')).toBeVisible()
  expect(document.getElementById('read_draft')).not.toBeVisible()
  expect(
    screen.queryByRole('heading', { level: 2, name: 'Write in a note' }),
  ).toBeNull()

  // Act
  await user.clear(field)
  await user.type(field, 'kanban')

  // Assert
  expect(screen.getByText('Nothing on this page has “kanban”.')).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Show all' }))

  // Assert
  expect(document.getElementById('read_draft')).toBeVisible()
  expect(field).toHaveFocus()
})

test('the header marks the part of the website that a visitor is in', async () => {
  // Act
  show('/help/undo', await visitArticle('undo'))

  // Assert
  const main = screen.getByRole('navigation', { name: 'Main' })
  expect(within(main).getByRole('link', { name: 'Help' })).toHaveAttribute(
    'aria-current',
    'true',
  )
  expect(
    within(main).getByRole('link', { name: 'Download' }),
  ).not.toHaveAttribute('aria-current')
})

test('the command for an agent can be copied with one press', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/ai-agents', await visitArticle('ai-agents'))

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Copy', description: 'Codex' }),
  )

  // Assert
  expect(await navigator.clipboard.readText()).toBe(
    'codex mcp add corelive -- "/Applications/CoreLive.app/Contents/Helpers/corelive-mcp"',
  )
  expect(screen.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(screen.getByText('Codex: Copied.')).toHaveAttribute('role', 'status')
})

test('when the browser does not allow copying, the page says what to do', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/ai-agents', await visitArticle('ai-agents'))
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
    new Error('Not allowed'),
  )

  // Act
  await user.click(screen.getAllByRole('button', { name: 'Copy' })[0]!)

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Select the text and press ⌘C.',
  )
})
