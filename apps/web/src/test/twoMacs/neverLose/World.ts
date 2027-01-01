/**
 * One person with their Macs and the website, who does what a made-up sequence says.
 *
 * After every act the promises of {@link Promised} are looked at. The website is read only after something
 * could have changed it, because every question to the database takes time.
 *
 * @module test/twoMacs/neverLose/World
 */
import type { DeletedCategory } from '@/server/schemas/category'

import { Person, type WebsiteLook } from '../Person'
import { TestMac, type ClockAndIds } from '../TestMac'

import { type Act, type CategoryAct, type Device, type MacName } from './acts'
import { answerQuestions, type Choice } from './answerQuestions'
import { checkAgreement } from './checkAgreement'
import { isRefusal } from './isRefusal'
import { Kinship } from './Kinship'
import { LateChanges } from './LateChanges'
import { MacSide, pathOf, type ShownCategory } from './MacSide'
import { Violation } from './Violation'

const SECOND = 1000
const DAY = 24 * 60 * 60 * SECOND
/** Every sequence starts at this moment, so nothing depends on the clock of the computer. */
const START = Date.parse('2026-11-02T00:00:00.000Z')
/** More questions in a row than this are questions without an end. */
const ROUNDS_TO_SETTLE = 8

/** Thrown when an act names something that is not there, because {@link shorten} has left out its maker. */
class DoesNotFit extends Error {}

/** What was there on the way to a fault, and tells a known one from a new one. */
export type Sign =
  /** A new category has the name that an older one still has on the website. */
  | 'a name that is used again'
  | 'the Undo of a deletion on the website'
  /** Two Macs hold it after a copy of the files, and a Mac does not ask about a line that it has settled. */
  | 'a line that another Mac has changed'
  | 'a line that went with a deletion which was taken back'
  | 'a category that was deleted in two places'
  /** A category stands inside one that stands inside another. The list of the Mac does not show it. */
  | 'a third level'
  /** The website has refused a new category, and the Mac does not say so. */
  | 'a category that was refused in silence'
  | 'a deletion that was given up'
  | 'a copy of lines that were not sent yet'

type Outcome = 'done' | 'refused' | 'does not fit'

/** Finds something, or says that the act does not fit here. */
function need<Thing>(thing: Thing | undefined | null): Thing {
  if (thing === undefined || thing === null) throw new DoesNotFit()
  return thing
}

export class World {
  readonly person = new Person()
  readonly macs = new Map<MacName, MacSide>()
  website: WebsiteLook = { categories: [], lines: [] }
  /** What the Undo on the website would take back. */
  lastDeletion: DeletedCategory | null = null
  private readonly met = new Set<Sign>()

  private readonly kinship = new Kinship()
  private readonly websiteMarks = new Map<number, number>()
  private readonly lateChanges = new LateChanges()
  private step = 0
  private time = START
  private ids = 0
  private readonly source: ClockAndIds = {
    // A millisecond more at each look, so that no two moments are the same.
    now: () => ++this.time,
    // In order, so that a second run sorts everything in the same way.
    nextId: () =>
      `c0de0000-0000-4000-8000-${String(++this.ids).padStart(12, '0')}`,
  }

  /** A person with one new Mac. */
  static async start(): Promise<World> {
    const world = new World()
    await world.addMac(
      'MacBook',
      await TestMac.unpack(world.person, world.source),
    )
    return world
  }

  private async addMac(name: MacName, mac: TestMac): Promise<MacSide> {
    const side = new MacSide(name, mac, this.kinship)
    await side.refresh()
    const first = this.macs.get('MacBook')
    this.macs.set(name, side)
    // General is the same one everywhere.
    if (first) side.marks.set(side.look.categories[0]!.id, first.general)
    return side
  }

  get signs(): ReadonlySet<Sign> {
    const signs = new Set(this.met)
    for (const { look } of this.macs.values()) {
      if (look.hasThirdLevel) signs.add('a third level')
      if (look.hasRefusedCategory)
        signs.add('a category that was refused in silence')
    }
    return signs
  }

  /** Deletes the account and the files. */
  async end(): Promise<void> {
    for (const { mac } of this.macs.values()) await mac.throwAway()
    await this.person.leave()
  }

  /** Does one act, and looks at the promises.
   * @returns
   * - `refused`: CoreLive has given a reason, and nothing has changed
   * - `does not fit`: the act names something that is not there
   * @throws {@link Violation} at the first broken promise.
   */
  async perform(act: Act): Promise<Outcome> {
    this.step++
    this.time += act.soon ? SECOND / 5 : 5 * SECOND
    let outcome: Outcome = 'done'
    try {
      await this.do(act)
    } catch (error) {
      if (error instanceof Violation) throw error
      if (error instanceof DoesNotFit) return 'does not fit'
      if (!isRefusal(error))
        throw new Violation('nothing breaks', String(error))
      outcome = 'refused'
    }
    await this.check()
    return outcome
  }

  private async check(): Promise<void> {
    for (const side of this.macs.values()) {
      await side.mac.doDueWork()
      await side.refresh()
      side.checkWriting()
      const [about] = side.look.emptyQuestions
      if (about)
        throw new Violation(
          'a question has a reason',
          `the ${side.name} asks which version of ${about} to keep, and both are the same`,
        )
    }
  }

  private side(name: MacName): MacSide {
    return need(this.macs.get(name))
  }

  private async do(act: Act): Promise<void> {
    if (act.on === 'website') return this.doOnWebsite(act)
    if (act.do === 'wait') {
      this.time += act.days * DAY
      return
    }
    if (act.do === 'set up') return this.setUp(act.as)
    const side = this.side(act.on)
    switch (act.do) {
      case 'make':
      case 'rename':
      case 'place':
      case 'delete':
        return this.changeCategoryOnMac(side, act)
      case 'open':
        need(side.find(act.category))
        return side.mac.openCategory(act.category)
      case 'move the writing': {
        const from = need(side.find(act.category, true))
        const into = need(side.find(act.into))
        await side.mac.moveWriting(from.id, act.into)
        this.kinship.delete(side.markOf(from.id), side.markOf(into.id))
        return
      }
      case 'quit and open':
        return side.mac.reopen()
      case 'clear finished lines':
        return side.mac.clearFinishedLines(act.isOn)
      case 'sync':
        return this.sync(side, act.trouble, act.meanwhile)
      case 'answer':
        if (!side.look.questions) throw new DoesNotFit()
        return this.answer(side, act.with)
      default:
        return this.changeLine(side, act)
    }
  }

  private async setUp(
    as: 'a new Mac' | 'a copy of the MacBook',
  ): Promise<void> {
    if (this.macs.has('Mac mini')) throw new DoesNotFit()
    const old = this.side('MacBook')
    if (as === 'a new Mac') {
      await this.addMac(
        'Mac mini',
        await TestMac.unpack(this.person, this.source),
      )
      return
    }
    if (
      old.look.finished.some(
        ({ id }) => !this.website.lines.some((line) => line.id === id),
      )
    )
      this.met.add('a copy of lines that were not sent yet')
    const side = await this.addMac('Mac mini', await old.mac.copy())
    for (const [id, mark] of old.marks) side.marks.set(id, mark)
    for (const [words, written] of old.written)
      side.written.set(words, structuredClone(written))
    for (const [id, shown] of old.changedHere) side.changedHere.set(id, shown)
    side.seenStep = old.seenStep
    side.seen = old.seen
    side.lastUndone = old.lastUndone
    for (const mark of old.changedCategories) side.changedCategories.add(mark)
    for (const mark of old.madeMain) side.madeMain.add(mark)
    for (const id of old.madeHere) side.madeHere.add(id)
    for (const id of old.deletedHere) side.deletedHere.add(id)
    for (const id of old.replacedHere) side.replacedHere.add(id)
    for (const id of old.changedElsewhere) side.changedElsewhere.add(id)
  }

  private async changeLine(
    side: MacSide,
    act: Extract<Act, { words: string }>,
  ): Promise<void> {
    const { mac } = side
    const { words } = act
    switch (act.do) {
      case 'write':
      case 'change': {
        const isNew = act.do === 'write'
        const written = isNew ? words : act.to
        if (this.isUsed(written)) throw new DoesNotFit()
        if (isNew) {
          need(side.find(act.in))
          await mac.write(written, act.in)
        } else {
          await mac.rewrite(need(side.line(words)).rowId, written)
          this.forgetRow(side, words)
        }
        await side.refresh()
        return side.expect(written, { state: 'open' })
      }
      case 'take out':
        await mac.rewrite(need(side.line(words)).rowId, null)
        return this.forgetRow(side, words)
      case 'finish': {
        const line = need(side.line(words))
        if (line.isChecked) throw new DoesNotFit()
        await mac.finishRow(line.rowId)
        const { categoryId } = line
        return this.expectLine(side, words, { state: 'finished', categoryId })
      }
      case 'redo': {
        const undone = need(side.lastUndone)
        const isStillOpen = side.look.lines.some(
          ({ rowId, isChecked }) => rowId === undone.lineId && !isChecked,
        )
        // The editor does it only for the line that it has opened last, while its words are the same.
        if (undone.title !== words || !isStillOpen || !side.line(words))
          throw new DoesNotFit()
        await mac.redo(undone)
        side.lastUndone = null
        return this.expectLine(side, words, { state: 'finished' })
      }
      default:
        return this.changeRecord(side, act, need(side.record(words)))
    }
  }

  /** What a person can do with a line that is finished. */
  private async changeRecord(
    side: MacSide,
    act: Extract<Act, { do: 'undo' | 'correct the time' | 'move the line' }>,
    record: NonNullable<ReturnType<MacSide['record']>>,
  ): Promise<void> {
    const { mac } = side
    const wanted: Parameters<MacSide['expect']>[1] = {
      state: act.do === 'undo' ? 'open' : 'finished',
    }
    if (act.do === 'undo') side.lastUndone = await mac.undo(record.id)
    else if (act.do === 'correct the time') {
      wanted.completedAt = record.completedAt - act.daysEarlier * DAY
      await mac.correctTime(record.id, wanted.completedAt)
    } else {
      wanted.categoryId = need(side.find(act.to)).id
      await mac.move(record.id, act.to)
    }
    side.noteOwnChange(record)
    await this.expectLine(side, act.words, wanted)
  }

  private async expectLine(
    side: MacSide,
    words: string,
    wanted: Parameters<MacSide['expect']>[1],
  ): Promise<void> {
    await side.refresh()
    side.expect(words, wanted)
    this.tellHolders(side, words)
  }

  /** How many different lines the person has written so far. */
  get usedWords(): number {
    return new Set(
      [...this.macs.values()].flatMap(({ written }) => [...written.keys()]),
    ).size
  }

  private isUsed(words: string): boolean {
    return [...this.macs.values()].some(({ written }) => written.has(words))
  }

  /** The person has deleted the row. A finished line stays one. */
  private forgetRow(side: MacSide, words: string): void {
    const written = need(side.written.get(words))
    if (!side.record(words)) written.state = 'deleted'
  }

  /** Two Macs hold the same line after a copy of the files. What the person does on one may arrive on the other. */
  private tellHolders(side: MacSide, words: string): void {
    const mine = side.written.get(words)!
    for (const other of this.macs.values()) {
      const theirs = other === side ? undefined : other.written.get(words)
      if (!mine.recordId || theirs?.recordId !== mine.recordId) continue
      theirs.isUndoneElsewhere ||= mine.state === 'open'
      theirs.places.push(...mine.places)
      theirs.times.push(...mine.times)
      mine.places.push(...theirs.places)
      mine.times.push(...theirs.times)
    }
  }

  private async changeCategoryOnMac(
    side: MacSide,
    act: CategoryAct,
  ): Promise<void> {
    const { mac } = side
    if (act.do === 'make') {
      const main = act.inside === null ? null : need(side.find(act.inside))
      const id = await mac.createCategory(act.name, act.inside ?? undefined)
      side.markOf(id)
      side.madeHere.add(id)
      if (main) this.noteNewMain(side, side.markOf(main.id))
      return
    }
    const { id: here } = need(side.find(act.category))
    const mark = side.markOf(here)
    if (act.do === 'delete') {
      const into = need(side.find(act.into))
      const there = side.look.websiteIds[here]
      await mac.deleteCategory(act.category, act.into)
      if (there !== undefined) side.deletedHere.add(there)
      return this.noteDeletion(mark, side.markOf(into.id))
    }
    if (act.do === 'rename') await mac.renameCategory(act.category, act.to)
    else {
      const main = act.inside === null ? null : need(side.find(act.inside))
      await mac.moveCategory(act.category, act.inside)
      if (main) this.noteNewMain(side, side.markOf(main.id))
    }
    side.changedCategories.add(mark)
  }

  /** The person has put a category into another one. When that is a subcategory on the website, it is a main one here
   * now, and the website has to hear of it. */
  private noteNewMain(side: MacSide, mark: number): void {
    const there = this.website.categories.find(({ id }) =>
      this.kinship.isSame(mark, this.websiteMark(id)),
    )
    if (there && there.parentId !== null) side.madeMain.add(mark)
  }

  /** Remembers where the writing of a deleted category belongs now. */
  private noteDeletion(from: number, into: number): void {
    if (this.kinship.delete(from, into))
      this.met.add('a category that was deleted in two places')
  }

  private async doOnWebsite(
    act: Extract<Act, { on: 'website' }>,
  ): Promise<void> {
    // Before its first sync a person has no account.
    if (!this.website.categories.length) throw new DoesNotFit()
    if (act.do === 'take the deletion back') {
      await this.person.undoDeletion(need(this.lastDeletion))
      this.met.add('the Undo of a deletion on the website')
      this.lastDeletion = null
    } else if (act.do === 'make') {
      const inside = act.inside === null ? null : this.onWebsite(act.inside).id
      const id = await this.person.createCategory(act.name, inside)
      this.websiteMarks.set(id, this.kinship.create())
    } else {
      const { id } = this.onWebsite(act.category)
      if (act.do === 'rename')
        await this.person.updateCategory(id, { name: act.to })
      else if (act.do === 'place')
        await this.person.updateCategory(id, {
          parentId: act.inside === null ? null : this.onWebsite(act.inside).id,
        })
      else {
        const into = this.onWebsite(act.into).id
        this.lastDeletion = await this.person.deleteCategory(id, into)
        this.noteDeletion(this.websiteMark(id), this.websiteMark(into))
      }
    }
    await this.noteWebsite('website')
  }

  private onWebsite(path: string): WebsiteLook['categories'][number] {
    const { categories } = this.website
    return need(
      categories.find((category) => pathOf(category, categories) === path),
    )
  }

  private websiteMark(id: number): number {
    const mark = this.websiteMarks.get(id) ?? this.kinship.create()
    this.websiteMarks.set(id, mark)
    return mark
  }

  private async sync(
    side: MacSide,
    trouble?: TestMac['connection'],
    meanwhile?: Act,
  ): Promise<void> {
    const { mac } = side
    const before = side.look.categories
    if (trouble !== 'offline') this.compareNames(side)
    mac.connection = trouble ?? 'online'
    // The sync loop takes every error for a lost connection, so this one has to wait until it is done.
    let brokenMeanwhile: unknown
    if (meanwhile)
      mac.whileAnswerIsOnItsWay = async (): Promise<void> =>
        this.doMeanwhile(side, meanwhile).catch((error: unknown) => {
          brokenMeanwhile = error
        })
    let ends: string[]
    try {
      ends = await mac.sync()
    } catch (error) {
      throw new Violation(
        'sync comes to rest',
        `${side.name}: ${String(error)}`,
      )
    } finally {
      mac.connection = 'online'
      mac.whileAnswerIsOnItsWay = null
    }
    if (brokenMeanwhile) throw brokenMeanwhile as Error
    if (trouble === 'offline') return
    await this.noteWebsite(side.name)
    side.seen = this.website
    const isComplete = !trouble && ends.at(-1) === 'idle'
    if (!trouble && !isComplete)
      throw new Violation(
        'sync comes to rest',
        `the sync of the ${side.name} ends with "${ends.at(-1)}" although it has a connection. ${mac.serverError ?? 'The website has answered everything'}`,
      )
    this.joinSameNames(side, before)
    // A lost word is worse than two lists that differ, so it is looked for first.
    side.checkWriting()
    if (isComplete) {
      side.seenStep = this.step
      side.changedHere.clear()
      // What waits for an answer has not been sent yet.
      if (!side.look.questions) {
        side.changedCategories.clear()
        side.replacedHere.clear()
      }
      side.changedElsewhere.clear()
      if (side.look.hasThirdLevel)
        throw new Violation(
          'all have the same categories',
          `after a complete sync the ${side.name} has a category inside a subcategory`,
        )
      checkAgreement(side, this.website)
    }
  }

  /** Looks for a new category on the Mac that has the name of another one on the website.
   *
   * When the person has given that name elsewhere since the last sync, the two become one. When this Mac knew the
   * other one under that name, the person has renamed, moved or deleted it here, and the two have to stay apart.
   */
  private compareNames(side: MacSide): void {
    const { categories } = this.website
    for (const [here, there] of Object.entries(side.look.websiteIds)) {
      const other = categories.find(({ id }) => id === there)
      const mine = other && side.find(pathOf(other, categories))
      if (!mine || mine.id === here) continue
      const known = side.seen.categories.find(({ id }) => id === there)
      if (known && pathOf(known, side.seen.categories) === mine.path)
        this.met.add('a name that is used again')
      else this.kinship.join(side.markOf(mine.id), side.markOf(here))
    }
  }

  /** Does an act when the website has answered a sync, and the Mac does not know it yet. */
  private async doMeanwhile(side: MacSide, act: Act): Promise<void> {
    await this.noteWebsite(side.name)
    await side.refresh()
    try {
      await this.do(act)
    } catch (error) {
      if (!(error instanceof DoesNotFit) && !isRefusal(error)) throw error
    }
  }

  /** Two categories that got the same name in two places become one, and that one has the name that the person gave. */
  private joinSameNames(side: MacSide, before: readonly ShownCategory[]): void {
    for (const old of before) {
      if (side.look.categories.some(({ id }) => id === old.id)) continue
      // A subcategory becomes a main one when its main category is deleted, and can meet its name there.
      const hasMovedUp =
        old.parentId !== null &&
        !side.look.categories.some(
          ({ id, isDeleted }) => id === old.parentId && !isDeleted,
        )
      const namesake =
        side.find(old.path) ?? (hasMovedUp ? side.find(old.name) : undefined)
      if (namesake)
        this.kinship.join(side.markOf(old.id), side.markOf(namesake.id))
    }
  }

  /** A Mac remembers which of its categories the website has, and under which number. */
  private linkCategories(side: MacSide): void {
    for (const [here, there] of Object.entries(side.look.websiteIds)) {
      const isNewHere = !side.marks.has(here)
      if (isNewHere) side.marks.set(here, this.websiteMark(there))
      // Made in two places with one name, they are one for the Mac from now on.
      else this.kinship.join(side.markOf(here), this.websiteMark(there))
    }
  }

  /** A sync gives a category on the website another name or place only when the person did that on this Mac. */
  private checkCategories(
    before: WebsiteLook,
    after: WebsiteLook,
    side: MacSide,
  ): void {
    for (const old of before.categories) {
      const now = after.categories.find(({ id }) => id === old.id)
      const isOld = (mark: number): boolean =>
        this.kinship.isSame(mark, this.websiteMark(old.id))
      // Its main category is gone, or a new one of the person has taken its place. Or the person has made it a main
      // one here, by putting another one into it.
      const isMadeMain =
        [...side.madeMain].some(isOld) &&
        after.categories.some(({ parentId }) => parentId === old.id)
      const isMainGone =
        !after.categories.some(({ id }) => id === old.parentId) ||
        side.replacedHere.has(old.parentId ?? -1)
      const hasMovedUp = now?.parentId === null && (isMadeMain || isMainGone)
      const isSame =
        now?.name === old.name && (now.parentId === old.parentId || hasMovedUp)
      const isChangedHere = [...side.changedCategories].some(isOld)
      if (now && !isSame && !isChangedHere)
        throw new Violation(
          'nothing moves by itself',
          `a sync of the ${side.name} has made "${pathOf(now, after.categories)}" of the category "${pathOf(old, before.categories)}" on the website, and nobody has done that`,
        )
      if (now?.parentId === null)
        for (const mark of side.madeMain)
          if (isOld(mark)) side.madeMain.delete(mark)
    }
  }

  /** Remembers for every other Mac which categories have got another name or place now, or are there again. */
  private noteChangesElsewhere(
    before: WebsiteLook,
    after: WebsiteLook,
    by: Device,
  ): void {
    for (const now of after.categories) {
      const earlier = before.categories.find(({ id }) => id === now.id)
      // The deletion of its main category brings it to the top, and that is no choice.
      const hasMovedUp =
        now.parentId === null &&
        !after.categories.some(({ id }) => id === earlier?.parentId)
      const isSame =
        now.name === earlier?.name &&
        (now.parentId === earlier.parentId || hasMovedUp)
      if (isSame) continue
      for (const side of this.macs.values())
        if (side.name !== by) side.changedElsewhere.add(now.id)
    }
  }

  /** A line that was finished just now goes with the deletion of this Mac, also when its category comes back. Another
   * Mac with the same line never hears of that (#366). */
  private noteLinesOfReturned(
    before: WebsiteLook,
    after: WebsiteLook,
    side: MacSide,
  ): void {
    for (const { id, categoryId } of before.lines) {
      const now = after.lines.find((line) => line.id === id)
      const hasMoved =
        side.deletedHere.has(categoryId) &&
        after.categories.some((category) => category.id === categoryId) &&
        now !== undefined &&
        now.categoryId !== categoryId
      const isOnAnother = [...this.macs.values()].some(
        (other) =>
          other !== side && other.look.finished.some((line) => line.id === id),
      )
      if (hasMoved && isOnAnother)
        this.met.add('a line that went with a deletion which was taken back')
    }
  }

  /** A category that the person has deleted on this Mac comes back only when somebody has changed it elsewhere. */
  private checkReturns(side: MacSide): void {
    for (const there of side.deletedHere) {
      const now = this.website.categories.find(({ id }) => id === there)
      const here = side.look.categories.find(
        ({ id, isDeleted }) => !isDeleted && side.look.websiteIds[id] === there,
      )
      // Its deletion waits for an answer, or for another category.
      if (now && !here) continue
      side.deletedHere.delete(there)
      // A new category of the person can have taken its place.
      const isTheirs = here && side.madeHere.has(here.id)
      if (isTheirs) side.replacedHere.add(there)
      if (here && !isTheirs && !side.changedElsewhere.has(there))
        throw new Violation(
          'nothing comes back by itself',
          `"${here.path}" was deleted on the ${side.name}, and a sync has brought it back, although nobody has changed it elsewhere`,
        )
    }
  }

  /** Reads the website again, and finds what the device has changed there.
   * @throws {@link Violation} when it has replaced a change that it had not seen.
   */
  private async noteWebsite(by: Device): Promise<void> {
    const before = this.website
    const after = await this.person.look()
    this.website = after
    const side = by === 'website' ? null : this.side(by)
    this.lateChanges.note(before, after, this.step, side)
    this.noteChangesElsewhere(before, after, by)
    if (side) {
      await side.refresh()
      this.linkCategories(side)
      this.noteLinesOfReturned(before, after, side)
      this.checkReturns(side)
      this.checkCategories(before, after, side)
    }
    for (const { look, name } of this.macs.values())
      if (
        look.finished.some(({ id }) => {
          const news = this.lateChanges.newsOfLine(id, name)
          return news === 'changed' || news === 'taken back'
        })
      )
        this.met.add('a line that another Mac has changed')
  }

  /** Answers all questions of a Mac. What it shows then is what the person wanted. */
  private async answer(side: MacSide, choice: Choice): Promise<void> {
    const shownBefore = side.look.finished
    const { answeredLines, isDeletionGivenUp } = await answerQuestions(
      side.mac,
      choice,
      () => `New name ${++this.ids}`,
    )
    if (isDeletionGivenUp) {
      this.met.add('a deletion that was given up')
      side.deletedHere.clear()
    }
    // A category that the person keeps has a new number here.
    await side.refresh()
    this.linkCategories(side)
    for (const { id } of side.look.categories)
      side.changedCategories.add(side.markOf(id))
    for (const words of answeredLines) {
      const mine = shownBefore.find((record) => record.words === words)
      const theirs = this.website.lines.find(({ id }) => id === mine?.id)
      // The question has shown both versions, so the answer is a change that knows the one of the website.
      if (mine && theirs)
        side.noteOwnChange({ ...mine, completedAt: theirs.completedAt })
      const state = side.written.get(words)?.state
      if (state && state !== 'deleted') await this.expectLine(side, words, {})
    }
  }

  /** The person goes online with every Mac, and answers each question with what the website has.
   * @throws {@link Violation} when the questions do not end, or the sides do not agree then.
   */
  async settle(): Promise<void> {
    for (let round = 0; round < ROUNDS_TO_SETTLE; round++) {
      this.step++
      this.time += 3600 * SECOND
      const before = JSON.stringify([this.website, this.notesNow()])
      for (const side of this.macs.values()) await this.sync(side)
      await this.check()
      let hasAsked = false
      for (const side of this.macs.values()) {
        hasAsked = (await this.decide(side)) || hasAsked
        await this.check()
      }
      // With one Mac, its own sync has come to rest already. Another one can have something new for the first.
      const isAtRest =
        this.macs.size === 1 ||
        before === JSON.stringify([this.website, this.notesNow()])
      if (!hasAsked && isAtRest) {
        const waiting = [...this.macs.values()].find(({ look }) => look.unsent)
        if (!waiting) return
        throw new Violation(
          'sync comes to rest',
          `the ${waiting.name} has ${waiting.look.unsent} changes that it never sends, and it does not ask either`,
        )
      }
    }
    throw new Violation(
      'sync comes to rest',
      `CoreLive goes on asking or changing after ${ROUNDS_TO_SETTLE} rounds of answers`,
    )
  }

  private notesNow(): unknown {
    return [...this.macs.values()].map(({ look }) => [
      look.categories,
      look.lines,
      look.finished,
    ])
  }

  /** Answers the questions of a Mac, and moves the writing of categories that were deleted elsewhere. */
  private async decide(side: MacSide): Promise<boolean> {
    const deleted = side.look.categories.filter(({ isDeleted }) => isDeleted)
    const hasQuestions = side.look.questions > 0
    if (hasQuestions) await this.answer(side, 'the website')
    for (const { id } of deleted) {
      await side.mac.moveWriting(id, 'General')
      this.kinship.delete(side.markOf(id), side.general)
    }
    return hasQuestions || deleted.length > 0
  }
}
