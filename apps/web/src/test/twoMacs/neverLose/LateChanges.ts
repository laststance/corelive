/**
 * Finds the changes of a Mac that came late, and replaced on the website what the person had done elsewhere.
 *
 * @module test/twoMacs/neverLose/LateChanges
 */
import type { WebsiteLook } from '../Person'

import type { Device } from './acts'
import type { MacSide } from './MacSide'
import { Violation } from './Violation'

type WebsiteLine = WebsiteLook['lines'][number]

/** Who has last changed a finished line on the website. */
interface LastChange {
  step: number
  by: Device
  what: 'finished' | 'changed' | 'taken back'
}

export class LateChanges {
  private readonly lines = new Map<string, LastChange>()

  /** Compares the website before and after a device has changed something there.
   * @param side - The Mac that has synced. Null for the website itself, which is never late.
   * @throws {@link Violation} when it has replaced a change that it had not seen.
   */
  note(
    before: WebsiteLook,
    after: WebsiteLook,
    step: number,
    side: MacSide | null,
  ): void {
    const by = side?.name ?? 'website'
    for (const old of before.lines) {
      const now = after.lines.find(({ id }) => id === old.id)
      if (isLeftAlone(old, now, after, side)) continue
      const last = this.lines.get(old.id)
      // A Mac that has the line knows that it is finished, also when another Mac with the same files has sent it.
      const isNews =
        last !== undefined && last.by !== by && last.what !== 'finished'
      if (side && isNews && !hasSeen(side, old, last))
        throw new Violation(
          now ? 'a late change asks' : 'a late Undo asks',
          `"${old.title}" was ${last.what} on the ${last.by}. The ${by} did not know that, and has ${now ? 'changed the line' : 'taken the line back'} without a question`,
        )
      this.lines.set(old.id, {
        step,
        by,
        what: now ? 'changed' : 'taken back',
      })
    }
    for (const { id } of after.lines)
      if (!before.lines.some((old) => old.id === id))
        this.lines.set(id, { step, by, what: 'finished' })
    if (side) this.checkDeletions(before, after, side)
  }

  /** What the person has done last with a line on another device than this one, or null. */
  newsOfLine(lineId: string, here: Device): LastChange['what'] | null {
    const last = this.lines.get(lineId)
    return last && last.by !== here ? last.what : null
  }

  private checkDeletions(
    before: WebsiteLook,
    after: WebsiteLook,
    side: MacSide,
  ): void {
    for (const old of before.categories) {
      if (after.categories.some(({ id }) => id === old.id)) continue
      const news = this.newsOf(old, before, side)
      if (news)
        throw new Violation(
          'a late deletion asks',
          `the ${side.name} has deleted the category "${old.name}" without a question, and did not know that ${news}`,
        )
    }
  }

  /** What a Mac has not heard yet about a category of the website, or null. */
  private newsOf(
    category: WebsiteLook['categories'][number],
    { categories, lines }: WebsiteLook,
    { name, seen }: MacSide,
  ): string | null {
    const known = seen.categories.find(({ id }) => id === category.id)
    if (!known) return null
    if (known.name !== category.name)
      return `it had got this name in the place of "${known.name}"`
    // One whose main category was deleted becomes a main one. Nobody has chosen that.
    const isLeftAlone =
      known.parentId === category.parentId ||
      (category.parentId === null &&
        !categories.some(({ id }) => id === known.parentId))
    if (!isLeftAlone) return 'it had been moved to another place'
    const line = lines.find(
      ({ id, categoryId }) =>
        categoryId === category.id &&
        this.newsOfLine(id, name) &&
        !seen.lines.some((each) => each.id === id),
    )
    return line ? `"${line.title}" had been finished in it` : null
  }
}

/** Whether nobody has done anything with a line. One goes along with its category, when that is deleted or comes back. */
function isLeftAlone(
  old: WebsiteLine,
  now: WebsiteLine | undefined,
  after: WebsiteLook,
  side: MacSide | null,
): boolean {
  if (now?.completedAt !== old.completedAt) return false
  const isChosen =
    side?.changedHere.has(old.id) &&
    after.categories.some(({ id }) => id === old.categoryId)
  return now.categoryId === old.categoryId || !isChosen
}

/** Whether a Mac showed the last change of a line when the person changed it there. */
function hasSeen(side: MacSide, line: WebsiteLine, last: LastChange): boolean {
  const shown = side.changedHere.get(line.id)
  return last.step <= side.seenStep && shown?.completedAt === line.completedAt
}
