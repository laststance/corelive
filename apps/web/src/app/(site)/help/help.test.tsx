import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { usePathname } from 'next/navigation'
import type * as Navigation from 'next/navigation'
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'

import NotFound from '../../not-found'
import SiteLayout from '../layout'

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
import { ARTICLES, helpAddresses, nameOfPage, TOPICS } from './_content'
import { plainText } from './_content/parseInline'
import HelpPage from './page'
import { GET as getSearchData } from './search.json/route'

// Without Next, a picture has no size, and the page decides by it where the list of parts stands.
vi.mock('./_pictures/exp-light.webp', () => ({
  default: { src: '/exp-light.webp', width: 2208, height: 1240 },
}))

vi.mock('../download/latestMacRelease', () => ({
  getReleaseForPage: async () => null,
}))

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

/** Tells whether the filter left a row. */
const isVisible = (element: HTMLElement): boolean =>
  element.closest('[hidden]') === null

afterEach(() => {
  cleanup()
  // The filter writes its word into the address.
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

test('the start page says what CoreLive is, and leads to the first line in three steps', async () => {
  // Act
  render(<SiteLayout>{await HelpPage()}</SiteLayout>)

  // Assert
  expect(screen.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible()
  expect(
    screen.getByText(
      'CoreLive is the done notepad for Mac: press ⌘ Enter, and the line stays in your note and in your year, without an account.',
    ),
  ).toBeVisible()
  const firstLine = screen.getByRole('region', { name: 'Your first line' })
  expect(
    within(firstLine)
      .getAllByRole('listitem')
      .map((step) => step.querySelector('p')?.textContent),
  ).toEqual([
    'Open CoreLive. If you do not have it yet, download it.',
    'Write one thing, for example: Water the plants.',
    'Press ⌘command return, or click Finish the line. CoreLive puts a check mark in front, and the line stays.',
  ])
})

test('the start page has a link to every question and to every list of names', async () => {
  // Act
  render(<SiteLayout>{await HelpPage()}</SiteLayout>)

  // Assert
  const links = within(screen.getByRole('main'))
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'))
  const pages = helpAddresses().filter(
    (address) => address !== '/help' && !address.includes('#'),
  )
  expect(pages).toHaveLength(55)
  expect(links).toEqual(expect.arrayContaining(pages))
})

test('each block at the top of the help says how much it holds, and leads to its part of the page', async () => {
  // Act
  render(<SiteLayout>{await HelpPage()}</SiteLayout>)

  // Assert
  const blocks = within(
    screen.getByRole('navigation', { name: 'Topics' }),
  ).getAllByRole('link')
  expect(
    blocks.map((block) =>
      [...block.children].map(({ textContent }) => textContent).join(' | '),
    ),
  ).toEqual([
    'Write and finish | 8 questions',
    'Fix a problem | 12 questions',
    'Categories and notes | 3 questions',
    'Window and look | 5 questions',
    'Files and safety | 6 questions',
    'Account and connections | 9 questions',
    'About CoreLive | 6 questions',
    'Reference | 6 lists',
  ])
  expect(
    blocks.map(
      (block) =>
        document.querySelector(block.getAttribute('href')!)?.textContent,
    ),
  ).toEqual([
    'Write and finish',
    'Fix a problem',
    'Categories and notes',
    'Window and look',
    'Files and safety',
    'Account and connections',
    'About CoreLive',
    'Reference',
  ])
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
    'Click the line in the note, and Undo below the note. Right after you finish it, ⌘command Z does the same. There is no time limit.',
  )
  const article = screen.getByRole('article')
  expect(within(article).getAllByRole('listitem')[0]).toHaveTextContent(
    'Click Details at the top of the window.',
  )
  // One picture for light and one for dark; the style sheet shows one of them.
  expect(
    within(article).getAllByRole('img', { name: /^Details with two finished/ }),
  ).toHaveLength(2)
  const further = within(article).getByRole('region', { name: 'Also useful' })
  expect(
    within(further).getByRole('link', {
      name: 'How do I sort lines into categories?',
    }),
  ).toHaveAttribute('href', '/help/categories')
  expect(
    within(further).getByRole('link', {
      name: 'Undo, in LiveEditor',
    }),
  ).toHaveAttribute(
    'href',
    '/help/reference/live-editor#around-your-writing-undo',
  )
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
    name: 'How do I bring a finished line back?',
  })
  expect(current).toHaveAttribute('aria-current', 'page')
  expect(beside!.querySelectorAll('[aria-current]')).toHaveLength(1)
  const skip = screen.getByRole('link', { name: 'Skip to the text' })
  expect(document.querySelector(skip.getAttribute('href')!)).toContainElement(
    screen.getByRole('article'),
  )
})

// Value: protects=what a person wrote on the new Mac before; fails_when=the steps replace that folder again;
// no_claim=whether CoreLive can bring both together, which it cannot.
test('moving to a new Mac keeps the folder that is there already', async () => {
  // Act
  show('/help/new-mac', await visitArticle('new-mac'))

  // Assert
  const part = screen.getByRole('region', { name: 'On the new Mac' })
  expect(
    within(part)
      .getAllByRole('listitem')
      .map((step) => step.textContent)
      .slice(2, 4),
  ).toEqual([
    '3Rename the folder offline there to notes of this Mac. What you wrote on this Mac stays in it, but CoreLive does not show it.',
    '4Drag the folder offline from the old Mac into the folder CoreLive, beside notes of this Mac.',
  ])
  expect(part).not.toHaveTextContent('Replace')
})

test('every article with steps says what to do when they do not work', async () => {
  // Arrange
  const withSteps = ARTICLES.filter(({ steps }) => steps)
  expect(withSteps.length).toBeGreaterThan(20)

  for (const { slug, stuck } of withSteps) {
    // Act
    show(`/help/${slug}`, await visitArticle(slug))

    // Assert: each sign stands there in bold, with its help right behind it
    for (const { sign } of stuck ?? []) {
      const shown = [...document.querySelectorAll('strong')].find(
        ({ textContent }) => textContent === plainText(sign),
      )
      expect(shown, `${slug}: ${sign}`).toBeVisible()
      // Keys look different on the page, so this only asks for a whole sentence behind the sign.
      expect(
        shown!.parentElement!.textContent.slice(shown!.textContent.length + 1),
        `${slug}: ${sign}`,
      ).toMatch(/^\S.{15}/)
    }
    if (!stuck)
      expect(screen.getByText(/^Does it still not work\?/)).toBeVisible()
    cleanup()
  }
})

test('a person reads the steps before the picture, whatever its size', async () => {
  // Act
  show('/help/daily-lines', await visitArticle('daily-lines'))
  const [wide] = screen.getAllByRole('img', {
    name: /^Daily lines in Settings/,
  })
  const step = screen.getByText(/^Write one line in each row/)

  // Assert
  expect(
    step.compareDocumentPosition(wide!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  cleanup()

  // Act: this one is beside the steps on a wide screen
  show('/help/undo', await visitArticle('undo'))
  const [small] = screen.getAllByRole('img', { name: /^Details with two/ })

  // Assert
  expect(
    screen.getByText(/^Find the line under/).compareDocumentPosition(small!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
})

test('a small picture opens at its own size over the page, and Escape goes back', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/undo', await visitArticle('undo'))
  const [link] = screen.getAllByRole('link', { name: 'Open it in full size' })

  // Act
  await user.click(link!)

  // Assert
  const dialog = screen.getByRole('dialog', {
    name: 'Every finished line has its own Undo.',
  })
  expect(within(dialog).getAllByRole('img')[0]).toHaveAttribute('width', '360')

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(link).toHaveFocus())
})

test('an article leads to the ones before and after it, but a problem does not', async () => {
  // Act
  show('/help/first-line', await visitArticle('first-line'))

  // Assert
  expect(screen.getByText('Previous:').parentElement).toHaveTextContent(
    'Previous: How do I install CoreLive?',
  )
  expect(screen.getByText('Next:').parentElement).toHaveTextContent(
    'Next: How do I finish a line?',
  )
  cleanup()

  // Act
  show('/help/window-is-gone', await visitArticle('window-is-gone'))

  // Assert
  expect(screen.queryByText('Next:')).toBeNull()
})

test('an article that names a place in Settings says how to open Settings', async () => {
  // Act: this one has no step for it
  show('/help/window-is-gone', await visitArticle('window-is-gone'))

  // Assert
  expect(screen.getByText(/^To open Settings, press/)).toBeVisible()
  cleanup()

  // Act: the first step of this one says it already
  show('/help/sound', await visitArticle('sound'))

  // Assert
  expect(screen.queryByText(/^To open Settings, press/)).toBeNull()
})

// Value: protects=a person who reads "Settings ▸ General" and does not know how Settings opens; fails_when=the way
// to Settings stands far below the text that names it, or on an article that needs none; no_claim=whether the key
// itself is right, which `pnpm check:help` looks up on the page of all keys.
test.each([
  ['delete-account', /^To use CoreLive Dashboard again, click Sign in/],
  ['remove', /^In Settings\s▸ General, turn off/],
  // One of the lines for what can go wrong.
  ['install', /^You do not see Move to Applications\?/],
  ['window-is-gone', /^Turn off Hide when switching apps/],
  [
    'new-mac',
    /^Fonts, colors, Clear finished lines and Daily lines come along/,
  ],
  // Several of its parts name a place in Settings, and a person reads only one of them.
  ['missing-in-dashboard', /^It is still waiting on your Mac/],
])(
  '%s says how Settings opens right below the first text that needs it',
  async (slug, text) => {
    // Act
    show(`/help/${slug}`, await visitArticle(slug))

    // Assert
    expect(
      screen.getByText(/^To open Settings, press/).parentElement,
    ).toHaveTextContent(text)
  },
)

// Value: protects=a person who fixes something in macOS; fails_when=the help sends them to the Settings of CoreLive
// because the text names System Settings; no_claim=nothing about the text itself.
test('an article that only names System Settings does not explain the Settings of CoreLive', async () => {
  for (const slug of ['does-not-open', 'not-saved']) {
    // Act
    show(`/help/${slug}`, await visitArticle(slug))

    // Assert
    expect(screen.getAllByText(/^System Settings/)[0]).toBeVisible()
    expect(screen.queryByText(/^To open Settings, press/)).toBeNull()
    cleanup()
  }
})

// Value: protects=a person on a long article, who wants another part of it; fails_when=a long article
// has no list, the list leaves a part out, or a link in it leads to another part; no_claim=where the list stands
// on a screen.
test('every long article has a list that leads to each of them', async () => {
  // Arrange: one with a picture beside its steps has no room for a list
  const long = {
    'agent-does-not-connect': 'What fits',
    'ai-agents': 'On this page',
    'bring-writing-back': 'What fits',
    categories: 'On this page',
    'change-a-finished-line': 'What fits',
    'copy-of-my-writing': 'What fits',
    chrome: 'On this page',
    'chrome-does-not-add': 'What fits',
    'does-not-open': 'What fits',
    'find-a-line': 'What fits',
    'keep-the-window': 'What fits',
    'line-is-gone': 'What fits',
    'missing-in-dashboard': 'What fits',
    'new-mac': 'On this page',
    'older-notes': 'On this page',
    'page-does-not-open': 'What fits',
    remove: 'On this page',
    'report-a-problem': 'On this page',
    'sign-in': 'What fits',
    exp: 'On this page',
    'theme-and-text': 'On this page',
    'what-it-leaves-out': 'What fits',
    'window-is-gone': 'What fits',
  }
  const found: Record<string, string> = {}

  for (const { slug, notes } of ARTICLES) {
    // Act: without the frame, because 46 frames take longer than a test may
    render(await visitArticle(slug))
    const list = screen.queryByRole('navigation')

    // Assert
    if (list) {
      const name = list.getAttribute('aria-label')!
      found[slug] = name
      const parts = [...document.querySelectorAll('h2[id]')].filter(
        ({ id }) =>
          !['before-you-start', 'also-useful'].includes(id) &&
          // The last lines are no case.
          (name === 'On this page' || id !== 'good-to-know'),
      )
      expect(
        within(list)
          .getAllByRole('link')
          .map((link) => [link.getAttribute('href'), link.textContent]),
        slug,
      ).toEqual(parts.map(({ id, textContent }) => [`#${id}`, textContent]))
      if (name === 'On this page' && notes)
        expect(parts.at(-1)).toHaveTextContent('Good to know')
    }
    cleanup()
  }
  expect(found).toEqual(long)
})

// Value: protects=a person at the end of a page, who looks for the next one; fails_when="Also useful" repeats a link
// that the text or the last line has already, or has none at all; no_claim=whether the other links are useful.
test('"Also useful" has no page that the article leads to already', async () => {
  for (const { slug } of ARTICLES) {
    // Act
    show(`/help/${slug}`, await visitArticle(slug))

    // Assert
    const useful = [
      ...screen
        .getByRole('region', { name: 'Also useful' })
        .querySelectorAll('a'),
    ]
    const others = [...screen.getByRole('article').querySelectorAll('a')]
      // Every page asks which version a person has, and that is no way on.
      .filter(
        (link) =>
          !useful.includes(link) && link.textContent !== 'Which one do I have?',
      )
      .map((link) => link.getAttribute('href')?.split('#')[0])
    expect(useful.length, slug).toBeGreaterThan(0)
    expect(
      useful.filter((link) => others.includes(link.getAttribute('href')!)),
      slug,
    ).toEqual([])
    cleanup()
  }
})

// Value: protects=a person on a phone in the middle of a long article; fails_when=nothing says which part this is, or
// the way to the other parts is gone once the list has scrolled away; no_claim=how a real browser scrolls, which the
// check in a browser covers.
test('once the list of parts has scrolled away, a bar names the part and leads to the others', async () => {
  // Arrange
  /** Tells the page that the list is above the window. The links of Next.js watch other elements. */
  let scrollListAway = (): void => undefined
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly report: IntersectionObserverCallback
      constructor(report: IntersectionObserverCallback) {
        this.report = report
      }
      observe(element: Element): void {
        if (element.id !== 'parts') return
        const entry = {
          isIntersecting: false,
          boundingClientRect: new DOMRect(0, -400, 300, 200),
        }
        scrollListAway = (): void =>
          this.report(
            [entry as unknown as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          )
      }
      unobserve = vi.fn()
      disconnect = vi.fn()
    },
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const user = userEvent.setup()
  render(await visitArticle('chrome-does-not-add'))
  expect(screen.getAllByRole('navigation')).toHaveLength(1)

  // Act
  act(() => scrollListAway())
  // Without a layout every title is at the top of the window, so the last part is the current one.
  const name = screen.getByText(
    '“CoreLive could not list your categories. Try again.” or “CoreLive could not add this page.”',
    { selector: 'summary span' },
  )
  await user.click(name)

  // Assert
  expect(name).toBeVisible()
  expect(
    within(
      screen.getByRole('navigation', { name: 'On this page' }),
    ).getAllByRole('link'),
  ).toHaveLength(7)
})

// Value: protects=a person without a GitHub account; fails_when=the article sends them only to a page where they
// cannot write, or names an address that nobody reads; no_claim=what the owner decides about an address.
test('the article about reports says what works without a GitHub account', async () => {
  // Act
  show('/help/report-a-problem', await visitArticle('report-a-problem'))

  // Assert
  expect(
    screen.getByText(/CoreLive has no email address for help and no form yet/),
  ).toBeVisible()
  expect(
    screen.getByRole('link', { name: 'bring your writing back from a copy' }),
  ).toHaveAttribute('href', '/help/bring-writing-back')
  const link = screen.getByRole('link', {
    name: 'start a new report (on another website, in a new tab)',
  })
  expect(link).toHaveAttribute('target', '_blank')
  const report = new URL(link.getAttribute('href')!)
  expect(report.searchParams.get('body')).toMatch(
    /What I did[^]+What happened[^]+What I expected[^]+Version of CoreLive/,
  )
})

// Value: protects=somebody's newest notes while an older copy is open; fails_when=the steps delete or replace the
// newest folder, or never bring it back; no_claim=that Finder or Time Machine work as described.
test('looking at older notes keeps the newest ones, and leads back to them at any time', async () => {
  // Act
  show('/help/older-notes', await visitArticle('older-notes'))

  // Assert
  const stepsIn = (name: string): (string | null)[] =>
    within(screen.getByRole('region', { name }))
      .getAllByRole('listitem')
      .map((step) => step.textContent)
  const there = stepsIn('Look at the older notes')
  expect(there).toHaveLength(6)
  expect(there[0]).toBe('1Quit CoreLive with ⌘command Q.')
  expect(there[2]).toBe(
    '3Rename the folder offline to newest notes. It holds all that you have now. If a folder newest notes is there already, you did not finish the last time, so go back to your newest notes first.',
  )
  expect(there[3]).toMatch(
    // The last words are the line below the picture of this step.
    /hold ⌥option and drag it into this window instead\.A drawing\. CoreLive opens only the folder offline\./,
  )
  expect(there[4]).toMatch(
    /^5If you use an account, take your Mac off the internet/,
  )
  expect(there[5]).toMatch(/^6Open CoreLive\./)
  const back = stepsIn('Go back to your newest notes')
  expect(back).toHaveLength(5)
  expect(back[1]).toMatch(
    /If no folder newest notes is there, your newest notes are in place already, and you are done\./,
  )
  expect(back.slice(2)).toEqual([
    '3Rename offline to older notes, or to another name if there is one already. If there is no offline, go on with the next step.',
    '4Rename newest notes to offline.',
    '5Go online again, open CoreLive, and paste your text into a note.',
  ])
})

test('a part of an article has a link that a person can send', async () => {
  // Act
  show(
    '/help/change-a-finished-line',
    await visitArticle('change-a-finished-line'),
  )

  // Assert
  expect(
    screen.getByRole('link', { name: 'Link to Change its words' }),
  ).toHaveAttribute('href', '#change-its-words')
  expect(document.getElementById('change-its-words')).toHaveTextContent(
    'Change its words',
  )
})

test('an article with many cases begins with links to them', async () => {
  // Act
  show('/help/does-not-open', await visitArticle('does-not-open'))

  // Assert
  const list = screen.getByRole('navigation', { name: 'What fits' })
  const [first] = within(list).getAllByRole('link')
  expect(first).toHaveTextContent('Nothing happens when you open it')
  expect(
    document.querySelector(first!.getAttribute('href')!),
  ).toHaveTextContent('Nothing happens when you open it')
})

test('a warning stands before the steps that need it', async () => {
  // Act
  show('/help/new-mac', await visitArticle('new-mac'))

  // Assert
  const warning = screen.getByRole('region', { name: 'Before you start' })
  expect(warning).toHaveTextContent(
    /The folder from the old Mac takes the place of the one on the new Mac/,
  )
  expect(
    warning.compareDocumentPosition(
      screen.getByRole('heading', { name: 'On the old Mac' }),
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
  expect(screen.queryByRole('region', { name: 'Steps' })).toBeNull()
})

test('a key stands there with its sign and with the word that is printed on it', async () => {
  // Act
  show('/help/finish-a-line', await visitArticle('finish-a-line'))

  // Assert
  const steps = screen.getByRole('region', { name: 'Steps' })
  expect(
    [...steps.querySelectorAll('kbd')].map((key) => key.textContent),
  ).toEqual(['⌘command', 'return'])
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
  expect(
    screen.getByRole('link', {
      name: 'the list (on another website, in a new tab)',
    }),
  ).toHaveAttribute('href', 'https://github.com/laststance/corelive/issues')
})

test('the settings page explains each setting with its choices and its first value', async () => {
  // Act
  show('/help/reference/mac-settings', await visitReference('mac-settings'))

  // Assert
  const row = document.getElementById('appearance-font')!
  expect(within(row).getByText('Font')).toBeVisible()
  expect(row).toHaveTextContent('Choices: Monospace, Sans-serif, Serif')
  expect(row).toHaveTextContent('Default: Sans-serif')
  const [parts] = screen.getAllByRole('navigation', { name: 'On this page' })
  const target = within(parts!)
    .getByRole('link', { name: /^Shortcuts & sound/ })
    .getAttribute('href')!
  expect(document.querySelector(target)).toHaveTextContent('Shortcuts & sound')
})

test('the menu page shows the keys beside the items', async () => {
  // Act
  show('/help/reference/menus', await visitReference('menus'))

  // Assert
  const row = document.getElementById('file-save-to-file')!
  expect(
    [...row.querySelectorAll('kbd')].map((key) => key.textContent),
  ).toEqual(['⌘command', 'S'])
})

test('the tool page has an example request for each tool, and says which ones only read', () => {
  // Act
  show('/help/reference/agent-tools', AgentToolsPage())

  // Assert
  expect(
    screen.getByText(
      / 17 of them only read\. CoreLive does not ask before an agent uses one\.$/,
    ),
  ).toBeVisible()
  const read = document.getElementById('read_draft')!
  expect(read).toHaveTextContent('Only reads')
  expect(read).toHaveTextContent('“What is in my current note?”')
  expect(document.getElementById('sign_out')).not.toHaveTextContent(
    'Only reads',
  )
  expect(document.getElementById('edit_draft')).toHaveTextContent(
    'Careful: CoreLive keeps no copy of the old text.',
  )
  expect(screen.getAllByText('Example:')).toHaveLength(98)
  expect(screen.queryByText('“”')).not.toBeInTheDocument()
})

test('the page of keys starts with the key that finishes a line', () => {
  // Act
  show('/help/reference/keys', KeysPage())

  // Assert
  const first = screen.getAllByRole('definition')[0]!
  expect(first).toHaveTextContent(
    'Finishes the line you are in, or all lines that you selected.',
  )
  expect(first.previousElementSibling).toHaveTextContent('⌘command')
})

test('an address without a page gives the 404 page with a search and a way back', async () => {
  // Act / Assert
  await expect(visitArticle('nothing')).rejects.toThrow(
    'NEXT_HTTP_ERROR_FALLBACK;404',
  )
  await expect(visitReference('nothing')).rejects.toThrow(
    'NEXT_HTTP_ERROR_FALLBACK;404',
  )
  vi.mocked(usePathname).mockReturnValue('/help/nothing')
  render(<NotFound />)
  expect(
    screen.getByRole('heading', { name: 'There is no page at this address' }),
  ).toBeVisible()
  expect(screen.getByText('/help/nothing')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Search the help' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'All questions' })).toHaveAttribute(
    'href',
    '/help',
  )
  cleanup()

  // Act / Assert: another address is no question
  vi.mocked(usePathname).mockReturnValue('/helpful')
  render(<NotFound />)
  expect(screen.queryByRole('link', { name: 'All questions' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Start page' })).toBeVisible()
})

test('an address with a space is a search for its words', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => getSearchData()),
  )
  onTestFinished(() => void vi.unstubAllGlobals())
  vi.mocked(usePathname).mockReturnValue('/help/export%20notes')

  // Act
  render(<NotFound />)

  // Assert
  expect(
    await screen.findByRole('button', {
      name: 'Search the help for “export notes”',
    }),
  ).toBeVisible()
})

// Value: protects=a wrong guess has a second way beside it; fails_when=the words of an address of the help are thrown away as soon as a page looks near; no_claim=which page is near.
test('an address of the help keeps its words for the search, also beside a guess', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => getSearchData()),
  )
  onTestFinished(() => void vi.unstubAllGlobals())
  vi.mocked(usePathname).mockReturnValue('/help/where-is-my-window')
  render(<NotFound />)
  expect(
    screen.getByRole('link', { name: 'Where is my writing?' }),
  ).toBeVisible()

  // Act
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Search the help for “where is my window”',
    }),
  )

  // Assert
  expect(
    await screen.findByRole('option', { name: /^Where did my window go\?/ }),
  ).toBeVisible()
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
    description: 'Click in the line, and press ⌘ return.',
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
  expect(listArticles()).toHaveLength(49)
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
  // 49 questions, 6 lists, 275 names of screens and menus, 98 tools and 27 keys.
  expect(entries).toHaveLength(455)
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
  expect(nameOfPage('reference/keys#while-you-write-starts-a-new-line')).toBe(
    'Starts a new line, in All keys',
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

// Value: protects=finding one of 98 rows; fails_when=the filter hides a row that fits, leaves an empty part, or does
// not say that nothing fits; no_claim=nothing beyond protects.
test('the filter of a long page leaves the rows with the word, and Show all brings the rest back', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/reference/agent-tools', AgentToolsPage())
  const field = screen.getByRole('searchbox', { name: 'Filter 98 tools' })

  // Act
  await user.type(field, 'exp+')

  // Assert
  expect(document.getElementById('open_exp')).toBeVisible()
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
  await user.click(screen.getByRole('button', { name: 'Copy the command' }))

  // Assert
  expect(await navigator.clipboard.readText()).toBe(
    '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  )
  expect(screen.getByText('Copied.')).toBeVisible()
})

test('both articles about agents name every state that Settings can show', async () => {
  for (const slug of ['ai-agents', 'agent-does-not-connect']) {
    // Act
    show(`/help/${slug}`, await visitArticle(slug))

    // Assert
    const text = document.getElementById('help-text')!.textContent
    for (const state of [
      '“Connected”',
      '“Not connected”',
      '“Not installed”',
      '“Connected to another copy of CoreLive”',
      '“has something else under the name corelive”',
      '“did not say whether it is connected”',
      '“CoreLive cannot read”',
    ])
      expect(text).toContain(state)
    expect(text).toContain(
      'These pages are for CoreLive 0.39.0 Alpha and later.',
    )
    cleanup()
  }
})

// Value: protects=readers with an older Safari; fails_when=a reference page needs a function that Safari has only
// since 17.4; no_claim=other functions that an old browser lacks.
test('a reference page opens in a browser without checkVisibility', async () => {
  // Arrange
  const original = Object.getOwnPropertyDescriptor(
    Element.prototype,
    'checkVisibility',
  )
  Reflect.deleteProperty(Element.prototype, 'checkVisibility')
  onTestFinished(() => {
    if (original)
      Object.defineProperty(Element.prototype, 'checkVisibility', original)
  })

  // Act
  show('/help/reference/menus', await visitReference('menus'))

  // Assert
  expect(screen.getByRole('heading', { level: 1, name: 'Menus' })).toBeVisible()
})

// Value: protects=a person whose steps did not work; fails_when=the page shows only the first of several troubles, or a
// trouble without its help; no_claim=whether the help is right, which people check against the code.
test('an article names each thing that can go wrong, with what helps right behind it', async () => {
  // Act
  show('/help/needs-recovery', await visitArticle('needs-recovery'))

  // Assert
  expect(
    [...document.querySelectorAll('strong')]
      .filter(
        (sign) => sign.textContent.endsWith('?') && sign.checkVisibility(),
      )
      .map(({ parentElement }) => parentElement!.textContent),
  ).toEqual([
    expect.stringMatching(
      /^You do not see Preview recovery copy\? CoreLive found no copy that it can open\./,
    ),
    expect.stringMatching(
      /^You have no copy at all\? Keep the file from Export files, and tell us\./,
    ),
  ])
})

// Value: protects=a person who looks for one name on a long list; fails_when=the large picture stands between the filter and
// the rows, or stays there while somebody filters; no_claim=where it is in a real window.
test('the filter of a list stands above its picture, and the picture goes away for a word', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/reference/dashboard', await visitReference('dashboard'))
  const field = screen.getByRole('searchbox', { name: /^Filter/ })
  const [picture] = screen.getAllByRole('img', {
    name: /with numbers on its parts/,
  })

  // Assert
  expect(
    field.compareDocumentPosition(picture!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()

  // Act
  await user.type(field, 'journal')

  // Assert
  expect(picture).not.toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Clear the filter' }))

  // Assert
  expect(picture).toBeVisible()
})

// Value: protects=a person who looks for something that an agent can do; fails_when=the filter finds a tool in a folded list
// and leaves the list closed, or the list never closes again; no_claim=the lists that are always open.
test('tools that few people need are folded, and a word of the filter opens them', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/reference/agent-tools', <AgentToolsPage />)
  const row = document.getElementById('paste_text')!

  // Assert
  expect(row).not.toBeVisible()
  expect(document.getElementById('read_draft')).toBeVisible()

  // Act
  const field = screen.getByRole('searchbox', { name: /^Filter/ })
  await user.type(field, 'paste')

  // Assert
  expect(row).toBeVisible()

  // Act
  await user.clear(field)

  // Assert
  expect(row).not.toBeVisible()
})

// Value: protects=a person who comes from the search to a tool in a folded list; fails_when=the page opens with the list
// closed, or a link on the page leaves it closed; no_claim=browsers that open the list by themselves.
test('a link to a row in a folded list opens the list', async () => {
  // Arrange
  window.history.replaceState(null, '', '#paste_text')
  onTestFinished(() => window.history.replaceState(null, '', '/'))

  // Act: the page opens at this address
  show('/help/reference/agent-tools', <AgentToolsPage />)

  // Assert
  expect(document.getElementById('paste_text')).toBeVisible()
  expect(document.getElementById('open_live_editor')).not.toBeVisible()

  // Act: a link on the page leads to another list
  window.history.replaceState(null, '', '#open_live_editor')
  act(() => {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })

  // Assert
  expect(document.getElementById('open_live_editor')).toBeVisible()
})

// Value: protects=a person who reads a list that says "Show these 6 tools" while one is shown; fails_when=the button of a
// folded list stays while somebody filters, or does not come back; no_claim=the count beside the field.
test('the button of a folded list is only there while nothing is filtered', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/reference/mac-settings', await visitReference('mac-settings'))
  const button = screen.getByText(/^Show these \d+ settings and buttons$/)
  const field = screen.getByRole('searchbox', { name: /^Filter/ })
  expect(button).toBeVisible()

  // Act and assert
  await user.type(field, 'save')
  expect(button).not.toBeVisible()
  await user.clear(field)
  expect(button).toBeVisible()
})

// Value: protects=a person who looks for the case that fits; fails_when=the first case is marked before anybody has got to
// one, as if it were the answer, or the steps of another article lose their mark; no_claim=the mark while a person scrolls.
test('a list of cases marks none at the start, and a list of steps marks the first', async () => {
  // Arrange: a wide window, where the list stands beside the text
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  onTestFinished(() => void vi.unstubAllGlobals())
  // No title has got to the line at which a person reads.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 400, 300, 30),
  )
  onTestFinished(() => void vi.restoreAllMocks())

  // Act
  show('/help/window-is-gone', await visitArticle('window-is-gone'))

  // Assert
  const cases = screen.getByRole('navigation', { name: 'What fits' })
  expect(within(cases).getAllByRole('link').length).toBeGreaterThan(3)
  expect(cases.querySelector('[aria-current]')).toBeNull()

  // Act
  cleanup()
  show('/help/chrome', await visitArticle('chrome'))

  // Assert
  expect(
    screen
      .getByRole('navigation', { name: 'On this page' })
      .querySelector('[aria-current]'),
  ).toHaveTextContent('Add the extension once')
})

// Value: protects=a person who looks for the message that they see; fails_when=the parts that belong together have no line
// above the first one, or one above each; no_claim=the list of parts beside the text.
test('parts that belong together stand below one line', async () => {
  // Act
  show('/help/does-not-open', await visitArticle('does-not-open'))

  // Assert: once in the list of parts, and once above the first part
  for (const group of [
    'No message',
    'A message from macOS',
    'A message from CoreLive',
  ])
    expect(screen.getAllByText(group), group).toHaveLength(2)
})

// Value: protects=a new person who has no word to search for; fails_when=the start page has no short list before the long
// one; no_claim=which questions are the best ones.
test('the start page names five questions before all others', async () => {
  // Act
  show('/help', await HelpPage())

  // Assert
  expect(
    within(screen.getByRole('list', { name: 'Read these first' }))
      .getAllByRole('link')
      .map(({ textContent }) => textContent),
  ).toEqual([
    'How do I bring a finished line back?',
    'Where did my window go?',
    'Where is my writing?',
    'How do I make a copy of all my writing?',
    'Do I need an account?',
  ])
})

// Value: protects=a person who goes back to a list that they had filtered; fails_when=Back clears the word of the filter,
// because the row of the same address is hidden at that moment; no_claim=where the browser scrolls.
test('Back brings the word of the filter again, also when the address has a row', async () => {
  // Arrange: another word hides the row
  const user = userEvent.setup()
  show('/help/reference/agent-tools', <AgentToolsPage />)
  const field = screen.getByRole('searchbox', { name: /^Filter/ })
  await user.type(field, 'journal')
  expect(document.getElementById('paste_text')).not.toBeVisible()

  // Act: the browser goes back, and tells it in two events
  window.history.replaceState(null, '', '?filter=paste#paste_text')
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })

  // Assert
  expect(field).toHaveValue('paste')
  expect(document.getElementById('paste_text')).toBeVisible()
})

// Value: protects=a person who filters in the middle of a long page; fails_when=the results stay above the window, so
// the page looks as if it had none; no_claim=how far a real browser scrolls, which the check in a browser covers.
test('a word in the filter brings the first results into view', async () => {
  // Arrange: the person is far below the count of the results
  const user = userEvent.setup()
  show('/help/reference/menus', await visitReference('menus'))
  const count = screen.getByRole('status')
  const scroll = vi.fn()
  count.scrollIntoView = scroll
  vi.spyOn(count, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, -900, 300, 20),
  )

  // Act
  await user.type(screen.getByRole('searchbox', { name: /^Filter/ }), 'z')

  // Assert
  expect(count).toHaveTextContent(/results?$/)
  expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
})

test('a link to a row that the filter hides shows all rows again', async () => {
  // Arrange
  const user = userEvent.setup()
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  show('/help/reference/mac-settings', await visitReference('mac-settings'))
  const field = screen.getByRole('searchbox')
  await user.type(field, 'sound')
  const row = document.getElementById('daily-lines-daily-lines')!
  expect(row).not.toBeVisible()

  // Act
  window.location.hash = '#daily-lines-daily-lines'
  window.dispatchEvent(new HashChangeEvent('hashchange'))

  // Assert
  await waitFor(() => expect(row).toBeVisible())
  expect(row).toHaveFocus()
  expect(field).toHaveValue('')
})

test('the list of parts only has the parts that the filter leaves', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/reference/mac-settings', await visitReference('mac-settings'))

  // Act
  await user.type(screen.getByRole('searchbox'), 'preview')

  // Assert
  const [parts] = screen.getAllByRole('navigation', { name: 'On this page' })
  expect(
    within(parts!)
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toEqual(['Shortcuts & sound1'])
})

test('the filter of the keys knows "cmd" and any order of the keys', async () => {
  // Arrange
  const user = userEvent.setup()
  show('/help/reference/keys', KeysPage())
  const field = screen.getByRole('searchbox')

  // Act
  await user.type(field, 'cmd shift s')

  // Assert
  expect(screen.getAllByRole('definition').filter(isVisible)).toHaveLength(1)

  // Act
  await user.clear(field)
  await user.type(field, 'command return')

  // Assert
  expect(
    screen
      .getAllByRole('definition')
      .filter(isVisible)
      .map((row) => row.textContent),
  ).toContain('Finishes the line you are in, or all lines that you selected.')
})

test('the 404 page offers the page whose address looks most like the wrong one', () => {
  // Arrange
  vi.mocked(usePathname).mockReturnValue('/help/daily-line')

  // Act
  render(<NotFound />)

  // Assert
  expect(
    screen.getByRole('link', {
      name: 'How do I get the same lines every day?',
    }),
  ).toHaveAttribute('href', '/help/daily-lines')
  cleanup()

  // Act
  vi.mocked(usePathname).mockReturnValue('/help/reference/key')
  render(<NotFound />)

  // Assert
  expect(screen.getByRole('link', { name: 'All keys' })).toHaveAttribute(
    'href',
    '/help/reference/keys',
  )
  cleanup()

  // Act: a typing mistake in one of two words
  vi.mocked(usePathname).mockReturnValue('/help/reference/setings')
  render(<NotFound />)

  // Assert
  expect(screen.getByText('Did you mean this page?')).toBeVisible()
  expect(
    within(screen.getByRole('main')).getByRole('link', { name: /Settings/ }),
  ).toBeVisible()
  cleanup()

  // Act: one word of a longer address says nothing about what a person wanted
  vi.mocked(usePathname).mockReturnValue('/help/nothing')
  render(<NotFound />)

  // Assert
  expect(screen.queryByText(/Did you mean/)).toBeNull()
  cleanup()

  // Act
  vi.mocked(usePathname).mockReturnValue('/xyz')
  render(<NotFound />)

  // Assert
  expect(screen.queryByText(/Did you mean/)).toBeNull()
})

// Value: protects=every reader; fails_when=a place of an article draws the marks of a text as they are, such as the stars of
// a bold word; no_claim=texts of the lists of names.
test(
  'no article shows the marks that its texts are written with',
  { timeout: 60_000 },
  async () => {
    for (const { slug } of ARTICLES) {
      // Act
      show(`/help/${slug}`, await visitArticle(slug))

      // Assert: what a person copies or types may have such signs
      const article = screen.getByRole('article').cloneNode(true) as HTMLElement
      for (const code of article.querySelectorAll('code')) code.remove()
      expect(article.textContent, slug).not.toMatch(/\*\*|__|\[\[|`|\]\(/)
      cleanup()
    }
  },
)

// Value: protects=a person who is stuck; fails_when=an article about a problem does not say how to know that it is
// over; no_claim=whether that sign is right.
test('every article about a problem says when it worked, and where to go when it did not', async () => {
  // Arrange
  const problems = TOPICS.find(({ title }) => title === 'Fix a problem')!
  expect(problems.articles.length).toBeGreaterThan(9)

  for (const { slug } of problems.articles) {
    // Act
    show(`/help/${slug}`, await visitArticle(slug))

    // Assert
    expect(screen.getByText('It worked when:')).toBeVisible()
    if (slug !== 'report-a-problem')
      expect(screen.getByText(/^Does it still not work\?/)).toBeVisible()
    cleanup()
  }
})

// Value: protects=a person who opens a link that somebody sent, or reloads; fails_when=the rows are all back and the
// word is gone; no_claim=nothing about the history of the browser.
test('the word of the filter is in the address, and a page that opens with one shows only its rows', async () => {
  // Arrange
  const user = userEvent.setup()
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  window.history.replaceState(null, '', '/help/reference/menus?filter=zoom')
  show('/help/reference/menus', await visitReference('menus'))
  const field = screen.getByRole('searchbox')

  // Assert
  expect(field).toHaveValue('zoom')
  expect(document.getElementById('view-zoom-in')).toBeVisible()
  expect(document.getElementById('edit-undo')).not.toBeVisible()

  // Act
  await user.clear(field)
  await user.type(field, 'undo')

  // Assert
  expect(window.location.search).toBe('?filter=undo')
  expect(document.getElementById('edit-undo')).toBeVisible()

  // Act
  await user.clear(field)

  // Assert
  expect(window.location.search).toBe('')
})

test('a link with a word for the filter and a row that it hides shows the row', async () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/help/reference/menus?filter=zoom#edit-undo',
  )

  // Act
  show('/help/reference/menus', await visitReference('menus'))

  // Assert
  expect(document.getElementById('edit-undo')).toBeVisible()
  expect(screen.getByRole('searchbox')).toHaveValue('')
})

test('an address that no browser can read still opens the list with its filter', async () => {
  // Arrange
  window.history.replaceState(null, '', '/help/reference/menus?filter=zoom#%')

  // Act
  show('/help/reference/menus', await visitReference('menus'))

  // Assert
  expect(screen.getByRole('searchbox')).toHaveValue('zoom')
  expect(document.getElementById('edit-undo')).not.toBeVisible()
})

test('the back button brings the word of the filter back', async () => {
  // Arrange
  const user = userEvent.setup()
  window.history.replaceState(null, '', '/help/reference/menus?filter=zoom')
  show('/help/reference/menus', await visitReference('menus'))
  await user.clear(screen.getByRole('searchbox'))

  // Act: the browser goes back to the entry with the word
  window.history.replaceState(null, '', '/help/reference/menus?filter=zoom')
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })

  // Assert
  expect(screen.getByRole('searchbox')).toHaveValue('zoom')
  expect(document.getElementById('edit-undo')).not.toBeVisible()
})

test('a button of the filter keeps the word that a person typed', async () => {
  // Arrange
  const user = userEvent.setup()
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  show('/help/reference/agent-tools', AgentToolsPage())
  const field = screen.getByRole('searchbox')
  await user.type(field, 'Careful note')

  // Act
  await user.click(screen.getByRole('button', { name: 'Tools that only read' }))

  // Assert
  expect(field).toHaveValue('Careful note Only reads')

  // Act: the other button takes its place, and a second press takes it away
  await user.click(
    screen.getByRole('button', { name: 'Tools to be careful with' }),
  )
  expect(field).toHaveValue('Careful note Careful')
  await user.click(
    screen.getByRole('button', { name: 'Tools to be careful with' }),
  )

  // Assert
  expect(field).toHaveValue('Careful note')
})

test('a word in a row counts before the title of its part', async () => {
  // Arrange
  const user = userEvent.setup()
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  show('/help/reference/mac-settings', await visitReference('mac-settings'))
  const field = screen.getByRole('searchbox')

  // Act
  await user.type(field, 'sound')

  // Assert: the part is called "Shortcuts & sound"
  expect(document.getElementById('shortcuts-sound-which-sound')).toBeVisible()
  expect(
    document.getElementById('shortcuts-sound-second-shortcut'),
  ).not.toBeVisible()

  // Act
  await user.clear(field)
  await user.type(field, 'every section')

  // Assert: no row has these words, only the title "In every section"
  expect(
    document.getElementById('in-every-section-the-list-of-sections'),
  ).toBeVisible()
})

test('a row leads to the article that explains it in steps', async () => {
  // Act
  show('/help/reference/mac-settings', await visitReference('mac-settings'))

  // Assert
  const row = document.getElementById('daily-lines-daily-lines')!
  expect(
    within(row).getByRole('link', {
      name: 'How do I get the same lines every day?',
    }),
  ).toHaveAttribute('href', '/help/daily-lines')
})

test('without scripts, the 404 page guesses nothing, because the server does not know the address', () => {
  // Arrange
  vi.mocked(usePathname).mockReturnValue('/_not-found')

  // Act
  const html = renderToString(<NotFound />)

  // Assert
  expect(html).toContain('There is no page at this address')
  expect(html).not.toContain('Did you look for')
})

test('when nothing fits on a page, the word goes on into the search of the whole help', async () => {
  // Arrange
  const user = userEvent.setup()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => getSearchData()),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  show('/help/reference/menus', await visitReference('menus'))

  // Act
  await user.type(screen.getByRole('searchbox'), 'uninstall')
  await user.click(
    screen.getByRole('button', { name: 'Search the whole help' }),
  )

  // Assert
  expect(await screen.findByRole('combobox')).toHaveValue('uninstall')
  expect(
    await screen.findByRole('option', { name: /How do I remove CoreLive\?/ }),
  ).toBeVisible()
})
