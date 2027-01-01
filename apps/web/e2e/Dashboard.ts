// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `person`
import type { Locator, Page } from 'playwright-core'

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
    return this.part(part)
      .locator('[data-line-text]')
      .evaluateAll((texts) =>
        texts.map((text) => {
          let row = text.parentElement
          while (row && !row.querySelector('time')) row = row.parentElement
          return row?.innerText.trim().split(/\n+/).join(' · ') ?? ''
        }),
      )
  }

  /** Reads the days that the Journal shows, the newest first.
   * @example await dashboard.readDays() // => ['Thursday, December 31, 2026']
   */
  async readDays(): Promise<string[]> {
    return this.part('Journal')
      .getByRole('heading', { level: 3 })
      .allInnerTexts()
  }

  /** Reads the categories in the sidebar, each with the number beside it.
   * @example await dashboard.readSidebar() // => ['General: 0', 'Home: 2', 'Home / Kitchen: 1']
   */
  async readSidebar(): Promise<string[]> {
    return this.page
      .locator('a[href*="category="][href$="#journal"]')
      .evaluateAll((links) =>
        links.map(
          (link) =>
            `${link.ariaLabel}: ${Number.parseInt(link.nextElementSibling?.textContent ?? '0', 10) || 0}`,
        ),
      )
  }

  /** Reads the circles of EXP+.
   * @example await dashboard.readCircles() // => ['Home, 3 finished lines, 1 today']
   */
  async readCircles(): Promise<(string | null)[]> {
    return this.page
      .getByRole('list', { name: 'Categories', exact: true })
      .getByRole('button')
      .evaluateAll((circles) => circles.map(({ ariaLabel }) => ariaLabel))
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

  /** Presses Undo beside the news about the last change of a category, and waits for the news that it is done.
   * @example await dashboard.undo('Flat is called Home again.')
   */
  async undo(news: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Undo' }).click()
    await this.page.getByText(news, { exact: true }).waitFor()
  }
}
