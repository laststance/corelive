import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { ARTICLES } from '@/app/(site)/help/_content'
import { anchorFor } from '@/app/(site)/help/_content/anchors'
import RouteError from '@/app/error'
import { setWaitingPress } from '@/lib/waitingPress'

vi.mock('@/lib/logger', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))
/** What Next.js has found out with a request of its own, some moments before or after the failed page does. */
const nextJs = vi.hoisted(() => ({ isOffline: false }))
vi.mock('next/offline', () => ({ useOffline: () => nextJs.isOffline }))

afterEach(() => {
  nextJs.isOffline = false
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

// Value: protects=a page that never arrived is not blamed on CoreLive; fails_when=a part that got lost reads like a fault of the page; no_claim=every message that browsers use.
test.each([
  ['Failed to fetch', 'A part of this page did not arrive.'],
  ['Loading chunk 12 failed', 'A part of this page did not arrive.'],
  [
    'Failed to load chunk /_next/static/chunks/a.js',
    'A part of this page did not arrive.',
  ],
  ['items is not iterable', 'CoreLive had a problem on this page.'],
])('a page that failed with "%s" says: %s', (message, sentence) => {
  // Act
  render(<RouteError error={new Error(message)} retry={vi.fn()} />)

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(sentence)
})

// Value: protects=nobody looks for a fault in a connection that is fine; fails_when=a script that the server refuses, as an old tab gets it after an update, is called a lost connection; no_claim=why the server refuses it.
test('a refused script is no lost connection while the website answers', async () => {
  // Arrange
  const website = vi.fn().mockResolvedValue(new Response())
  vi.stubGlobal('fetch', website)
  const refused = Object.assign(new Error('Loading chunk 12 failed'), {
    name: 'ChunkLoadError',
  })

  // Act
  render(<RouteError error={refused} retry={vi.fn()} />)
  await waitFor(() => expect(website).toHaveBeenCalled())
  await act(async () => {
    await website.mock.results[0]?.value
  })

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'A part of this page did not arrive. “Try again” loads the page anew.',
  )
  expect(screen.getByRole('alert')).not.toHaveTextContent(/connection/)
  expect(screen.getByRole('link', { name: 'Start page' })).toBeVisible()
})

// Value: protects=somebody without a working network knows it at once, and gets the page without a press; fails_when=the page asks the website only after a press, or gives up when nothing answers; no_claim=why nothing answers.
test('a lost part without any answer says so at once, and opens when the website answers', async () => {
  // Arrange
  vi.useFakeTimers()
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const website = vi.fn().mockRejectedValue(new TypeError('Down'))
  vi.stubGlobal('fetch', website)

  // Act
  render(
    <RouteError error={new Error('Loading chunk 12 failed')} retry={vi.fn()} />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This website does not answer right now.',
  )
  expect(screen.getByRole('status')).toHaveTextContent(
    /This page opens by itself when the website answers\.$/,
  )
  expect(reload).not.toHaveBeenCalled()

  // Act
  website.mockResolvedValue(new Response())
  await act(async () => vi.advanceTimersByTimeAsync(20_000))

  // Assert
  expect(reload).toHaveBeenCalledTimes(1)
})

test('the browser tab names the failure and not the page that is gone', () => {
  // Arrange
  document.title = 'Settings'

  // Act
  render(<RouteError error={new Error('broken')} retry={vi.fn()} />)

  // Assert
  expect(document.title).toBe('This page could not open | CoreLive')
})

// Value: protects=a page whose script did not arrive can come back; fails_when="Try again" draws the same missing script again, which the browser remembers as failed; no_claim=the new document itself.
test('"Try again" loads the page anew after a lost script, and not without a connection', async () => {
  // Arrange
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const retry = vi.fn()
  render(
    <RouteError error={new Error('Loading chunk 12 failed')} retry={retry} />,
  )
  const button = screen.getByRole('button', { name: 'Try again' })

  // Act: a new document would only show the error page of the browser now.
  await userEvent.click(button)

  // Assert
  expect(reload).not.toHaveBeenCalled()

  // Act: the network is there a moment before the website answers.
  vi.useFakeTimers()
  const fetchPage = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Not yet'))
    .mockResolvedValue(new Response())
  vi.stubGlobal('fetch', fetchPage)
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  await vi.advanceTimersByTimeAsync(1_000)

  // Assert: a new document would be the error page of the browser now.
  expect(reload).not.toHaveBeenCalled()

  // Act
  await vi.advanceTimersByTimeAsync(2_000)

  // Assert: the page comes back by itself.
  expect(reload).toHaveBeenCalledTimes(1)
})

test('a failure of the server is not blamed on the connection', () => {
  // Act
  render(
    <RouteError
      error={Object.assign(new Error('Server'), { digest: '1234567' })}
      retry={vi.fn()}
    />,
  )

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'CoreLive had a problem. It is not your connection.',
  )
})

// Value: protects=the page says what is true now and no press ends on the error page of the browser; fails_when=the connection is read only when the page is drawn, or a try without one opens a new document; no_claim=what the browser calls offline.
test('a failed page notices that the connection goes, waits, and opens by itself when it is back', async () => {
  // Arrange
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')))
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const retry = vi.fn()
  render(
    <RouteError
      error={Object.assign(new Error('Server'), { digest: '1234567' })}
      retry={retry}
    />,
  )
  expect(screen.getByRole('link', { name: 'Start page' })).toBeVisible()

  // Act
  online.mockReturnValue(false)
  fireEvent(window, new Event('offline'))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('You are offline.')
  expect(screen.getByRole('alert')).not.toHaveTextContent(
    'It is not your connection.',
  )
  expect(screen.getByRole('status')).toHaveTextContent(
    'This page opens by itself when the connection is back.',
  )
  expect(screen.queryByRole('link', { name: 'Start page' })).toBeNull()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  expect(await screen.findByText(/^Still no connection at /)).toBeVisible()
  expect(retry).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()

  // Act
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))

  // Assert
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

// Value: protects=the page does not blame itself for a server that nobody reaches; fails_when=a try that got no answer still says "It is not your connection."; no_claim=why nothing answers.
test('a try that reaches no server says that the website does not answer', async () => {
  // Arrange
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Down')))
  render(
    <RouteError
      error={Object.assign(new Error('Server'), { digest: '1234567' })}
      retry={vi.fn()}
    />,
  )

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await act(async () => vi.advanceTimersByTimeAsync(10_000))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This website does not answer right now.',
  )
  expect(screen.getByRole('alert')).not.toHaveTextContent(
    'It is not your connection.',
  )
})

// Value: protects=a try always ends; fails_when=an answer that never comes leaves the button on "Trying…" for good, as in Safari, or a page that is only slow is called failed; no_claim=a page that comes back later.
test('a try without any answer ends, and the button can be pressed again', async () => {
  // Arrange
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))
  render(<RouteError error={new Error('Never again')} retry={vi.fn()} />)

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  expect(screen.getByRole('button', { name: 'Trying…' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(10_000))

  // Assert
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute(
    'aria-disabled',
    'false',
  )
  expect(
    screen.getByText(
      /^Last try at \d{1,2}:\d\d:\d\d( [AP]M)?\. It takes longer than usual\.$/,
    ),
  ).toBeVisible()
})

test('the browser tab names the failure as long as it stands there, and the open page after it', async () => {
  // Arrange
  const page = render(
    <RouteError error={new Error('broken')} retry={vi.fn()} />,
  )

  // Act
  document.title = 'Help | CoreLive'

  // Assert
  await waitFor(() =>
    expect(document.title).toBe('This page could not open | CoreLive'),
  )

  // Act: the page that the title belongs to is open now.
  page.unmount()

  // Assert
  expect(document.title).toBe('Help | CoreLive')
})

// Value: protects=somebody whose page came back by itself and failed again knows that it was tried; fails_when=the new document looks like a first failure; no_claim=the reload itself.
test('a page that was loaded again and fails again says so', () => {
  // Arrange
  window.sessionStorage.setItem('corelive.tried', `${Date.now()} /`)
  window.history.replaceState(null, '', '/')
  const age = vi.spyOn(performance, 'now').mockReturnValue(900)

  // Act
  const page = render(
    <RouteError error={new Error('Still broken')} retry={vi.fn()} />,
  )

  // Assert
  expect(screen.getByText(/It failed again\./)).toBeVisible()
  page.unmount()

  // Act: a later visit has nothing to do with it.
  const later = render(
    <RouteError error={new Error('Still broken')} retry={vi.fn()} />,
  )

  // Assert
  expect(screen.queryByText(/It failed again\./)).toBeNull()
  later.unmount()

  // Act: the try helped, and the page worked for a while.
  window.sessionStorage.setItem('corelive.tried', `${Date.now()} /`)
  age.mockReturnValue(20_000)
  render(<RouteError error={new Error('Still broken')} retry={vi.fn()} />)

  // Assert
  expect(screen.queryByText(/It failed again\./)).toBeNull()
})

// Value: protects=a page that waits keeps its promise to open by itself; fails_when=the questions end while the website is down; no_claim=how long a website is down.
test('a page that said that the website does not answer opens when it does', async () => {
  // Arrange
  vi.useFakeTimers()
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const website = vi.fn().mockRejectedValue(new TypeError('Down'))
  vi.stubGlobal('fetch', website)
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)
  fireEvent(window, new Event('online'))
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This website does not answer right now.',
  )
  expect(screen.getByRole('status')).toHaveTextContent(
    /This page opens by itself when the website answers\.$/,
  )

  // Act
  website.mockResolvedValue(new Response())
  await act(async () => vi.advanceTimersByTimeAsync(15_000))

  // Assert
  expect(reload).toHaveBeenCalledTimes(1)
})

// Value: protects=two ways back never open the page twice, or without a connection; fails_when=a press while the connection returns leaves the other questions running; no_claim=the order of the answers.
test('a press while the connection comes back opens the page once, and not after it went again', async () => {
  // Arrange
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const answers: (() => void)[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(
      async () =>
        new Promise<Response>((resolve) => {
          answers.push(() => resolve(new Response()))
        }),
    ),
  )
  render(
    <RouteError error={new Error('Loading chunk 12 failed')} retry={vi.fn()} />,
  )

  // Act
  fireEvent(window, new Event('online'))
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  answers.forEach((answer) => answer())

  // Assert
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))

  // Act
  answers.length = 0
  fireEvent(window, new Event('online'))
  fireEvent(window, new Event('offline'))
  answers.forEach((answer) => answer())
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

  // Assert
  expect(reload).toHaveBeenCalledTimes(1)
})

// Value: protects=the keyboard keeps its place; fails_when=the way out goes while it has the focus, and the next Tab starts at the top of the page; no_claim=the order of the buttons.
test('the keyboard goes to "Try again" when the way out goes away under it', () => {
  // Arrange
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)
  screen.getByRole('link', { name: 'Start page' }).focus()

  // Act
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent(window, new Event('offline'))

  // Assert
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()
})

// Value: protects=the page that somebody pressed comes before the one that failed; fails_when=the failed page loads itself and takes the pressed one away; no_claim=that Next.js opens it.
test('a link that waits goes before the failed page', async () => {
  // Arrange
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const website = vi.fn().mockResolvedValue(new Response())
  vi.stubGlobal('fetch', website)
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)
  setWaitingPress('“Help”')

  // Act
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(website).toHaveBeenCalled())
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

  // Assert
  expect(reload).not.toHaveBeenCalled()
  setWaitingPress(null)
})

// Value: protects=the last press counts, also when the website answers long after "Try again"; fails_when=the failed page loads itself and throws the pressed link away; no_claim=that Next.js opens the link.
test('a link pressed after an unanswered try goes before the failed page', async () => {
  // Arrange
  vi.useFakeTimers()
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const website = vi.fn().mockRejectedValue(new TypeError('Down'))
  vi.stubGlobal('fetch', website)
  render(
    <RouteError error={new Error('Loading chunk 12 failed')} retry={vi.fn()} />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await act(async () => vi.advanceTimersByTimeAsync(20_000))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This website does not answer right now.',
  )

  // Act
  act(() => setWaitingPress('“Help”'))
  website.mockResolvedValue(new Response())
  await act(async () => vi.advanceTimersByTimeAsync(30_000))

  // Assert
  expect(reload).not.toHaveBeenCalled()
  act(() => setWaitingPress(null))
})

// Value: protects=the help speaks of the very failure; fails_when=a page whose part got lost, or a silent website, leads to the advice for a page that failed by itself, or to a part that the help does not have; no_claim=the words of the help.
test('"What you can do" leads to the part of the help about this failure', async () => {
  // Arrange
  const parts = ARTICLES.find(
    ({ slug }) => slug === 'page-does-not-open',
  )!.ways!.map(({ title }) => `/help/page-does-not-open#${anchorFor(title)}`)
  const readHelpLink = (): string | null =>
    screen.getByRole('link', { name: 'What you can do' }).getAttribute('href')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))

  // Act
  const lost = render(
    <RouteError error={new Error('Loading chunk 12 failed')} retry={vi.fn()} />,
  )

  // Assert
  expect(readHelpLink()).toBe(
    '/help/page-does-not-open#a-part-of-this-page-did-not-arrive',
  )
  expect(parts).toContain(readHelpLink())
  lost.unmount()

  // Act
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)

  // Assert
  expect(readHelpLink()).toBe(
    '/help/page-does-not-open#this-page-could-not-open',
  )
  expect(parts).toContain(readHelpLink())

  // Act
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Down')))
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText('This website does not answer right now.')

  // Assert
  expect(readHelpLink()).toBe(
    '/help/page-does-not-open#this-website-does-not-answer-right-now',
  )
  expect(parts).toContain(readHelpLink())
})

// Value: protects=no way out leads to the error page of the browser; fails_when=a website that does not answer still offers its start page; no_claim=why nothing answers.
test('a website that does not answer has no way out to another of its pages', async () => {
  // Arrange
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Down')))
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)
  expect(screen.getByRole('link', { name: 'Start page' })).toBeVisible()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  await waitFor(() =>
    expect(screen.queryByRole('link', { name: 'Start page' })).toBeNull(),
  )
  vi.unstubAllGlobals()
})

// Value: protects=the page somebody went on to is never loaded anew under their hands; fails_when=a late answer of the website still opens the page that failed before; no_claim=how long an answer takes.
test.each([
  [
    'the connection came back',
    (): void => void fireEvent(window, new Event('online')),
  ],
  [
    'a press on "Try again"',
    (): void =>
      void fireEvent.click(screen.getByRole('button', { name: 'Try again' })),
  ],
])(
  'a failed page that somebody has left opens nothing any more: %s',
  async (_, begin) => {
    // Arrange: the website has not answered yet.
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => undefined)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const website = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(website.promise))
    const retry = vi.fn()
    const page = render(<RouteError error={new Error('Gone')} retry={retry} />)
    begin()

    // Act
    page.unmount()
    website.resolve(new Response())
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })

    // Assert
    expect(reload).not.toHaveBeenCalled()
    expect(retry).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  },
)

// Value: protects=a page that waits says so only as long as it is likely; fails_when=“opens in a moment” stands there for good while the website is down; no_claim=the exact seconds.
test('a connection without the website ends in the truth and in a button', async () => {
  // Arrange
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Down')))
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)

  // Act
  fireEvent(window, new Event('online'))
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('The connection is back.')
  expect(screen.getByRole('status')).toHaveTextContent(
    'The page opens in a moment.',
  )

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(20_000))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This website does not answer right now.',
  )
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// Value: protects=only one promise stands on the page; fails_when=the failed page still says that it opens by itself while a pressed link will; no_claim=that Next.js opens the link.
test('while a link waits, the failed page does not promise to open itself', async () => {
  // Arrange
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')))
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)
  expect(screen.getByRole('status')).toHaveTextContent(/opens by itself/)

  // Act
  act(() => setWaitingPress('“Help”'))

  // Assert
  expect(
    screen.getByText('“Help” opens when the connection is back.'),
  ).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('You are offline.')
  expect(screen.getByRole('alert')).not.toHaveTextContent(/opens/)
  expect(screen.getByRole('status')).not.toHaveTextContent(/opens/)
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()

  // Act: the network is there, and the website is not yet.
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('The connection is back.')
  expect(screen.getByRole('alert')).not.toHaveTextContent(/opens/)
  expect(screen.getByRole('status')).not.toHaveTextContent(/opens/)
  act(() => setWaitingPress(null))
})

test('a website that does not answer is no promise of the failed page while a link waits', async () => {
  // Arrange
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Down')))
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(/opens by itself/),
  )

  // Act
  act(() => setWaitingPress('“Help”'))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This website does not answer right now.',
  )
  expect(screen.getByRole('alert')).not.toHaveTextContent(/opens/)
  expect(screen.getByRole('status')).not.toHaveTextContent(/opens/)
  act(() => setWaitingPress(null))
})

// Value: protects=whoever gives the link up gets the failed page back, without a press; fails_when=the page has let its moment pass while the link waited, and then waits for good; no_claim=that Next.js lets go of its page, which QA covers.
test.each([
  [
    'the connection came back while the link waited',
    (): void => void fireEvent(window, new Event('online')),
  ],
  [
    '“Trying…” was pressed once more',
    (): void =>
      void fireEvent.click(screen.getByRole('button', { name: 'Trying…' })),
  ],
  ['the website answered a try while the link waited', (): void => undefined],
])(
  'after Cancel the failed page opens by itself: %s',
  async (_, letMomentPass) => {
    // Arrange: the website answers, and the page leaves the way free for the pressed link.
    vi.useFakeTimers()
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => undefined)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))
    nextJs.isOffline = true
    render(
      <RouteError
        error={new Error('Loading chunk 12 failed')}
        retry={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    act(() => setWaitingPress('“Help”'))
    letMomentPass()
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByText(/^“Help” opens/)).toBeVisible()

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => vi.advanceTimersByTimeAsync(1_000))

    // Assert
    expect(screen.queryByText(/“Help” opens/)).toBeNull()
    expect(reload).toHaveBeenCalledTimes(1)
  },
)

// Value: protects=a page that failed for the first time does not say that it was tried; fails_when=a link that has opened at last counts as given up, so its failed page loads once more without a press; no_claim=how Next.js opens the link.
test('a page that a waiting link has opened is not loaded again when it fails', async () => {
  // Arrange: the link waits until its page stands there.
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const website = vi.fn().mockResolvedValue(new Response())
  vi.stubGlobal('fetch', website)
  setWaitingPress('“Help”')
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)

  // Act: the page that was left takes the name of the link away.
  act(() => setWaitingPress(null))
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

  // Assert
  expect(website).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()
})

// Value: protects=no press ends on the error page of the browser; fails_when=Cancel loads the failed page at once, although the website is silent again, or says nothing about it; no_claim=how long it is silent.
test('after Cancel a silent website is waited for, and the page says so', async () => {
  // Arrange
  vi.useFakeTimers()
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const website = vi.fn().mockRejectedValue(new TypeError('Down'))
  vi.stubGlobal('fetch', website)
  nextJs.isOffline = true
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)
  act(() => setWaitingPress('“Help”'))

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(reload).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This website does not answer right now.',
  )
  expect(screen.getByRole('status')).toHaveTextContent(
    /This page opens by itself when the website answers\.$/,
  )

  // Act
  website.mockResolvedValue(new Response())
  await act(async () => vi.advanceTimersByTimeAsync(20_000))

  // Assert
  expect(reload).toHaveBeenCalledTimes(1)
})

// Value: protects=the last press counts; fails_when=the link still opens, or is still named, after "Try again"; no_claim=that Next.js lets go of its page when the address is written anew, which QA covers.
test('"Try again" gives up the link that waits, and the failed page opens instead', async () => {
  // Arrange
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')))
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  window.history.replaceState(null, '', 'http://localhost:3000/settings')
  const writeAddress = vi.spyOn(window.history, 'replaceState')
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  render(
    <>
      <a href="/privacy" onClick={(event) => event.preventDefault()}>
        What we keep
      </a>
      <RouteError error={new Error('Gone')} retry={vi.fn()} />
    </>,
  )
  fireEvent.click(screen.getByRole('link', { name: 'What we keep' }))
  expect(screen.getByText(/^“What we keep” opens/)).toBeVisible()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  expect(screen.queryByText(/“What we keep”/)).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('You are offline.')
  expect(screen.getByRole('status')).toHaveTextContent(
    /This page opens by itself when the connection is back\.$/,
  )
  expect(writeAddress).toHaveBeenCalledExactlyOnceWith(
    null,
    '',
    'http://localhost:3000/settings',
  )

  // Act
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))

  // Assert
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))

  // Act: the connection goes once more.
  online.mockReturnValue(false)
  fireEvent(window, new Event('offline'))

  // Assert
  expect(screen.queryByText(/“What we keep”/)).toBeNull()
  window.history.replaceState(null, '', '/')
})

// Value: protects=somebody without a connection is not asked whether the page keeps failing; fails_when=the question stands there although the cause is known; no_claim=the help itself.
test('without a connection only the help is offered, and no question', () => {
  // Arrange
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

  // Act
  render(<RouteError error={new Error('Gone')} retry={vi.fn()} />)

  // Assert
  expect(screen.getByRole('link', { name: 'What you can do' })).toBeVisible()
  expect(screen.queryByText('Does it keep failing?')).toBeNull()
})
