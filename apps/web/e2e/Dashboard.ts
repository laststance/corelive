// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `person`
import type { Locator, Page } from 'playwright-core'

/** Reads what stands in a part of the page, without what is hidden, one piece after the other. */
async function readTexts(part: Locator): Promise<string[]> {
  return (await part.innerText())
    .split('\n')
    .map((text) => text.trim())
    .filter(Boolean)
}

/** A page of CoreLive Dashboard in a browser, read and used as a person does. */
export class Dashboard {
  /** The tab, for what only one test reads or presses. */
  constructor(readonly page: Page) {}

  /** A part of the page with a heading, such as Today or Journal. */
  part(name: string): Locator {
    return this.page.getByRole('region', { name, exact: true })
  }

  /** Reads the finished lines in a part of the page, from top to bottom, each with its category and time.
   * @example await dashboard.readLines('Today') // => ['Buy bread · Home · 8:00 AM']
   */
  async readLines(part: string): Promise<string[]> {
    const texts = await readTexts(this.part(part))
    // The time stands alone, behind the words and the category.
    return texts.flatMap((text, place) =>
      /^\d+:\d\d [AP]M$/.test(text)
        ? [texts.slice(place - 2, place + 1).join(' · ')]
        : [],
    )
  }

  /** Stops the refresh that a visible page does by itself every 15 seconds. What an action forgets to refresh then
   * stays old, and the test does not pass by chance.
   * @example await dashboard.stopRefreshing()
   */
  async stopRefreshing(): Promise<void> {
    await this.page.evaluate(() =>
      Object.defineProperty(document, 'visibilityState', { value: 'hidden' }),
    )
  }

  /** Comes back to the page from another app. The page then asks for news.
   * @example await dashboard.comeBack()
   */
  async comeBack(): Promise<void> {
    await this.page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }

  /** Comes back to the page, and reads the finished lines in a part of it.
   * @example await expect.poll(async () => dashboard.readNews('Today')).toEqual([])
   */
  async readNews(part: string): Promise<string[]> {
    await this.comeBack()
    return this.readLines(part)
  }

  /** Reads the days that the Journal shows, the newest first.
   * @example await dashboard.readDays() // => ['Thursday, December 31, 2026']
   */
  async readDays(): Promise<string[]> {
    return this.part('Journal')
      .getByRole('heading', { level: 3 })
      .allInnerTexts()
  }

  /** Reads the categories in the sidebar, each with the number beside it. A subcategory stands behind a `>`.
   * @example await dashboard.readSidebar() // => ['General 0', 'Home 2', '> Kitchen 1']
   */
  async readSidebar(): Promise<string[]> {
    const list = this.page.getByRole('list').filter({
      has: this.page.getByRole('button', { name: 'Manage categories' }),
    })
    return list.getByRole('link').evaluateAll((links) =>
      (links as HTMLElement[]).map((link) => {
        const isInside = link.closest('ul')?.parentElement?.closest('li')
        const number = Number.parseInt(
          (link.nextElementSibling as HTMLElement | null)?.innerText ?? '0',
          10,
        )
        return `${isInside ? '> ' : ''}${link.innerText} ${number || 0}`
      }),
    )
  }

  /** Reads the categories of EXP+ with what stands beside them.
   * @example await dashboard.readCircles() // => ['Home +1 today 3', 'Kitchen 1']
   */
  async readCircles(): Promise<string[]> {
    const circles = await this.page
      .getByRole('list', { name: 'Categories', exact: true })
      .getByRole('button')
      .all()
    return Promise.all(
      circles.map(async (circle) => (await readTexts(circle)).join(' ')),
    )
  }

  /** Searches the Journal.
   * @example await dashboard.searchJournal('bread')
   */
  async searchJournal(words: string): Promise<void> {
    const field = this.part('Journal').getByRole('searchbox')
    await field.fill(words)
    await field.press('Enter')
  }

  /** Chooses an entry of a list that opens with a press.
   * @example await dashboard.choose('Filter finished lines by category', 'Home')
   */
  async choose(list: string, entry: string): Promise<void> {
    await this.page.getByRole('combobox', { name: list }).click()
    await this.page.getByRole('option', { name: entry, exact: true }).click()
  }

  /** Opens the form of a category in "Manage categories".
   * @example await dashboard.editCategory('Home')
   */
  async editCategory(path: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Manage categories' }).click()
    await this.page
      .getByRole('button', { name: `Edit ${path}`, exact: true })
      .click()
  }

  /** Saves the open form of a category, and goes back to the page.
   * @example await dashboard.saveCategory()
   */
  async saveCategory(): Promise<void> {
    await this.page.getByRole('button', { name: 'Save changes' }).click()
    await this.page
      .getByRole('button', { name: 'Save changes' })
      .waitFor({ state: 'hidden' })
    await this.page.keyboard.press('Escape')
  }

  /** Deletes a category that has finished lines, and goes back to the page.
   * @param destination - Where its lines go.
   * @example await dashboard.deleteCategory('Home', 'Garden')
   */
  async deleteCategory(path: string, destination: string): Promise<void> {
    await this.editCategory(path)
    await this.page
      .getByRole('button', { name: `Delete ${path}`, exact: true })
      .click()
    await this.choose('Move finished lines to', destination)
    const question = this.page.getByRole('alertdialog')
    await question.getByRole('button', { name: 'Delete' }).click()
    await question.waitFor({ state: 'hidden' })
    await this.page.keyboard.press('Escape')
  }

  /** Presses Undo beside the news about the last change of a category, and waits for the news that it is done.
   * @example await dashboard.undo('Flat is called Home again.')
   */
  async undo(news: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Undo' }).click()
    await this.page.getByText(news, { exact: true }).waitFor()
  }

  /** Deletes the account in Settings, and waits for the start page.
   * @example await dashboard.deleteAccount()
   */
  async deleteAccount(): Promise<void> {
    await this.page.goto('/settings')
    await this.page.getByRole('button', { name: 'Delete account' }).click()
    const question = this.page.getByRole('alertdialog')
    await question.getByRole('textbox').fill('delete')
    await question.getByRole('button', { name: 'Delete account' }).click()
    await this.page
      .getByRole('heading', { name: 'What you finish stays.' })
      .waitFor()
  }
}
