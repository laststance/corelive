// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `person`
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import type { RouterClient } from '@orpc/server'
import {
  chromium,
  devices,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
} from 'playwright-core'
import { inject, test as base } from 'vitest'

import type { AppRouter } from '@/server/router'

import { Calendar } from './calendar'
import { Dashboard } from './Dashboard'
import { signSession } from './server/internet'

/** CoreLive is for the Mac, so a person uses one, also when the tests run on Linux. */
const USER_AGENTS = {
  // Chrome itself writes "Intel" on every Mac. Playwright reads the chip from here, and CoreLive needs one of Apple.
  chromium: devices['Desktop Chrome'].userAgent.replace(
    /\(.*?\)/,
    '(Macintosh; ARM Mac OS X 10_15_7)',
  ),
  webkit: devices['Desktop Safari'].userAgent,
}

/**
 * Opens a browser window without cookies, where every other host is the made-up internet.
 * @param browser - From the fixture `browser`.
 * @param timeZone - Where the person lives.
 * @example const window = await openWindow(browser, 'Asia/Tokyo')
 */
async function openWindow(
  browser: Browser,
  timeZone: string,
): Promise<BrowserContext> {
  const window = await browser.newContext({
    baseURL: inject('website'),
    locale: 'en-US',
    timezoneId: timeZone,
    userAgent: USER_AGENTS[inject('engine')],
    viewport: { width: 1280, height: 900 },
  })
  const { host } = new URL(inject('website'))
  await window.route(
    (url) => url.host !== host,
    async (route) => {
      const url = new URL(route.request().url())
      const answer = await fetch(
        `${inject('internet')}/${url.host}${url.pathname}`,
      )
      await route.fulfill({
        status: answer.status,
        headers: Object.fromEntries(answer.headers),
        body: Buffer.from(await answer.arrayBuffer()),
      })
    },
  )
  return window
}

const EMAIL = 'ada@example.com'

/** Somebody with a new account, who uses the website and finishes lines on a Mac. */
export class Person {
  /** As Clerk names an account. */
  readonly id = `user_${randomUUID().replaceAll('-', '')}`
  readonly calendar = Calendar.aroundNoon()
  /** Calls the server as this person, for what a test needs before it begins. */
  readonly api: RouterClient<AppRouter>
  /** The cookies of somebody who is signed in, for a browser or for the window of CoreLive for Mac. */
  readonly session = {
    __session: signSession(inject('sessionKey'), { id: this.id, email: EMAIL }),
    // Since when somebody is signed in
    __client_uat: '1',
  }
  private readonly windows: BrowserContext[] = []

  constructor(private readonly browser: Browser) {
    this.api = createORPCClient(
      new RPCLink({
        origin: inject('website'),
        url: '/api/orpc',
        headers: { Authorization: `Bearer ${this.session.__session}` },
      }),
    )
  }

  /** Finishes a line as CoreLive for Mac sends it.
   * @param words - The line.
   * @param place - Its category, and the day and time at which it was finished.
   * @example await person.finish('Buy bread', { category: 'Home', daysAgo: 1, time: '09:15' })
   */
  async finish(
    words: string,
    place: { category: string; daysAgo: number; time: string },
  ): Promise<void> {
    const { categories } = await this.api.category.list()
    const category = categories.find(({ name }) => name === place.category)
    if (!category) throw new Error(`There is no category ${place.category}.`)
    const finishedAt = this.calendar.moment(place.daysAgo, place.time)
    const { receipts } = await this.api.completed.syncApply({
      operations: [
        {
          operationId: randomUUID(),
          completionId: randomUUID(),
          deviceId: randomUUID(),
          revision: 1,
          expectedRemoteRevision: 0,
          kind: 'create',
          categoryId: category.id,
          title: words,
          completedAt: finishedAt,
          originalCompletedAt: finishedAt,
          timezone: this.calendar.timeZone,
        },
      ],
    })
    if (receipts[0]?.status !== 'applied')
      throw new Error(`The server refused “${words}”: ${receipts[0]?.reason}`)
  }

  /** Opens a page in a new browser where this person is signed in.
   * @example const dashboard = await person.open('/home')
   */
  async open(path: string): Promise<Dashboard> {
    const page = await this.openPage(path, this.session)
    // Until the page knows who is there, it keeps nothing for the account.
    await page.getByRole('button', { name: EMAIL }).waitFor()
    return new Dashboard(page)
  }

  /** Opens a page in a new browser where nobody is signed in.
   * @example const page = await person.openSignedOut('/')
   */
  async openSignedOut(path: string): Promise<Page> {
    return this.openPage(path, {})
  }

  private async openPage(
    path: string,
    cookies: Record<string, string>,
  ): Promise<Page> {
    const window = await openWindow(this.browser, this.calendar.timeZone)
    this.windows.push(window)
    await window.addCookies(
      Object.entries(cookies).map(([name, value]) => ({
        name,
        value,
        url: inject('website'),
      })),
    )
    const page = await window.newPage()
    await page.goto(path)
    // A press before React listens is lost. A person would press again.
    await page.waitForFunction(() =>
      Object.keys(document).some((key) => key.startsWith('__reactContainer')),
    )
    return page
  }

  /** Closes all windows, after a picture of each one when the test has failed.
   * @example await person.leave('failures/webkit-a-search')
   */
  async leave(failures: string | null): Promise<void> {
    const pages = this.windows.flatMap((window) => window.pages())
    if (failures) {
      await mkdir(failures, { recursive: true })
      // A page that hangs must not cost the picture of the next one.
      await Promise.allSettled(
        pages.map(async (page, index) =>
          page.screenshot({
            path: join(failures, `page-${index + 1}.png`),
            fullPage: true,
            timeout: 10_000,
          }),
        ),
      )
    }
    await Promise.all(
      this.windows.map(async (window) => {
        // An answer that is still on its way must not fail a test that has passed.
        await window.unrouteAll({ behavior: 'ignoreErrors' })
        await window.close()
      }),
    )
  }
}

/** A test with a person of its own, in the browser of the project.
 * @example test('a search finds a line', async ({ person }) => { await person.open('/home') })
 */
export const test = base
  // eslint-disable-next-line no-empty-pattern -- Vitest asks for a pattern here, also for an empty one
  .extend('browser', { scope: 'file' }, async ({}, { onCleanup }) => {
    const engine = inject('engine')
    const browser = await { chromium, webkit }[engine].launch({
      // Nobody at this computer hears a test.
      args: engine === 'chromium' ? ['--mute-audio'] : [],
      // What gets past the made-up internet, such as a redirect, ends here too.
      proxy: { server: inject('internet'), bypass: 'localhost' },
    })
    onCleanup(async () => browser.close())
    return browser
  })
  .extend('person', async ({ browser, task }, { onCleanup }) => {
    const person = new Person(browser)
    onCleanup(async () =>
      person.leave(
        task.result?.state === 'fail'
          ? join(
              import.meta.dirname,
              'failures',
              `${inject('engine')}-${task.name.replaceAll(/\W+/g, '-')}`,
            )
          : null,
      ),
    )
    return person
  })
