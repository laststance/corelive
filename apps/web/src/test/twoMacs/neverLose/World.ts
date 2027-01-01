/**
 * One person with their Macs and the website, who does what a made-up sequence says.
 *
 * After every act the promises of {@link Promised} are looked at. The website is read only after something
 * could have changed it, because every question to the database takes time.
 *
 * @module test/twoMacs/neverLose/World
 */
import { ORPCError } from '@orpc/client'

import type { DeletedCategory } from '@/server/schemas/category'

import { WorkspaceCommandError } from '../../../../../desktop/electron/offline/WorkspaceCommandError'
import { Person, type WebsiteLook } from '../Person'
import { TestMac, type ClockAndIds } from '../TestMac'

import { type Act, type CategoryAct, type Device, type MacName } from './acts'
import { Kinship } from './Kinship'
import { MacSide, pathOf, type ShownCategory, type Written } from './MacSide'
import { Violation } from './Violation'

const SECOND = 1000
const DAY = 24 * 60 * 60 * SECOND
/** Every sequence starts at this moment, so nothing depends on the clock of the computer. */
const START = Date.parse('2026-11-02T00:00:00.000Z')
/** More questions in a row than this are questions without an end. */
const ROUNDS_TO_SETTLE = 8

/** Thrown when an act names something that is not there, because {@link shorten} has left out its maker. */
class DoesNotFit extends Error {}

/** Who has last changed a finished line on the website. */
interface LastChange {
  step: number
  by: Device
  what: string
}

/** What was there on the way to a fault, and tells a known one from a new one. */
export type Sign =
  /** A category was made while the website still had an older one under that name. */
  | 'a name that is used again'
  | 'the Undo of a deletion on the website'
  /** Two Macs hold it after a copy of the files, and a Mac does not ask about a line that it has settled. */
  | 'a line that another Mac has changed'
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

/** Whether a Mac showed the last change of a line when the person changed it there. */
function hasSeen(
  side: MacSide,
  line: WebsiteLook['lines'][number],
  last: LastChange,
): boolean {
  const shown = side.changedHere.get(line.id)
  return last.step <= side.seenStep && shown?.completedAt === line.completedAt
}

/** Whether CoreLive has refused an act with a reason that the person reads. */
function isRefusal(error: unknown): boolean {
  return (
    error instanceof WorkspaceCommandError ||
    (error instanceof ORPCError && error.code !== 'INTERNAL_SERVER_ERROR')
  )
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
  private readonly lineChanges = new Map<string, LastChange>()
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
    const looks = [...this.macs.values()].map(({ look }) => look)
    return new Set<Sign>([
      ...this.met,
      ...(looks.some(({ hasThirdLevel }) => hasThirdLevel)
        ? (['a third level'] as const)
        : []),
      ...(looks.some(({ hasRefusedCategory }) => hasRefusedCategory)
        ? (['a category that was refused in silence'] as const)
        : []),
    ])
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
    this.time += 5 * SECOND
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
      await side.refresh()
      side.checkWriting()
    }
  }

  private side(name: MacName): MacSide {
    return need(this.macs.get(name))
  }

  private async do(act: Act): Promise<void> {
    if (act.on === 'website') return this.doOnWebsite(act)
    if (act.do === 'wait') return this.wait(act.days)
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
        return this.kinship.delete(side.markOf(from.id), side.markOf(into.id))
      }
      case 'quit and open':
        return side.mac.reopen()
      case 'sync':
        return this.sync(side, act.trouble, act.meanwhile)
      case 'answer':
        return this.answer(side, act.with)
      default:
        return this.changeLine(side, act)
    }
  }

  private async wait(days: number): Promise<void> {
    this.time += days * DAY
    for (const { mac } of this.macs.values()) await mac.doDueWork()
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
  }

  // Lines ---------------------------------------------------------------------------------------

  private async changeLine(
    side: MacSide,
    act: Extract<Act, { words: string }>,
  ): Promise<void> {
    const { mac } = side
    const { words } = act
    switch (act.do) {
      case 'write':
        need(side.find(act.in))
        if (this.isUsed(words)) throw new DoesNotFit()
        await mac.write(words, act.in)
        break
      case 'change': {
        if (this.isUsed(act.to)) throw new DoesNotFit()
        const line = need(side.line(words))
        await mac.rewrite(line.rowId, act.to)
        this.forgetRow(side, words)
        await side.refresh()
        return side.adopt(act.to)
      }
      case 'take out':
        await mac.rewrite(need(side.line(words)).rowId, null)
        return this.forgetRow(side, words)
      case 'finish': {
        const line = need(side.line(words))
        if (line.isChecked) throw new DoesNotFit()
        await mac.finishRow(line.rowId)
        break
      }
      case 'undo': {
        const record = need(side.record(words))
        side.lastUndone = await mac.undo(record.id)
        side.noteOwnChange(record)
        break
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
        break
      }
      case 'correct the time': {
        const record = need(side.record(words))
        await mac.correctTime(
          record.id,
          record.completedAt - act.daysEarlier * DAY,
        )
        side.noteOwnChange(record)
        break
      }
      case 'move the line': {
        need(side.find(act.to))
        const record = need(side.record(words))
        await mac.move(record.id, act.to)
        side.noteOwnChange(record)
        break
      }
    }
    await side.refresh()
    side.adopt(words)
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
      if (!theirs || theirs.recordId !== mine.recordId) continue
      theirs.places.push(...mine.places)
      theirs.times.push(...mine.times)
      mine.places.push(...theirs.places)
      mine.times.push(...theirs.times)
    }
  }

  // Categories ----------------------------------------------------------------------------------

  private async changeCategoryOnMac(
    side: MacSide,
    act: CategoryAct,
  ): Promise<void> {
    const { mac } = side
    if (act.do === 'make') {
      if (act.inside !== null) need(side.find(act.inside))
      const id = await mac.createCategory(act.name, act.inside ?? undefined)
      side.markOf(id)
      return
    }
    const category = need(side.find(act.category))
    if (act.do === 'rename') return mac.renameCategory(act.category, act.to)
    if (act.do === 'place') {
      if (act.inside !== null) need(side.find(act.inside))
      return mac.moveCategory(act.category, act.inside)
    }
    const into = need(side.find(act.into))
    await mac.deleteCategory(act.category, act.into)
    this.kinship.delete(side.markOf(category.id), side.markOf(into.id))
  }

  private async doOnWebsite(
    act: Extract<Act, { on: 'website' }>,
  ): Promise<void> {
    // Before its first sync a person has no account.
    if (!this.website.categories.length) throw new DoesNotFit()
    const { person } = this
    if (act.do === 'take the deletion back') {
      await person.undoDeletion(need(this.lastDeletion))
      this.met.add('the Undo of a deletion on the website')
      this.lastDeletion = null
    } else if (act.do === 'make') {
      const inside = act.inside === null ? null : this.onWebsite(act.inside).id
      const id = await person.createCategory(act.name, inside)
      this.websiteMarks.set(id, this.kinship.create())
    } else {
      const { id } = this.onWebsite(act.category)
      if (act.do === 'rename') await person.updateCategory(id, { name: act.to })
      else if (act.do === 'place')
        await person.updateCategory(id, {
          parentId: act.inside === null ? null : this.onWebsite(act.inside).id,
        })
      else {
        const into = this.onWebsite(act.into).id
        this.lastDeletion = await person.deleteCategory(id, into)
        this.kinship.delete(this.websiteMark(id), this.websiteMark(into))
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

  // Sync ----------------------------------------------------------------------------------------

  private async sync(
    side: MacSide,
    trouble?: TestMac['connection'],
    meanwhile?: Act,
  ): Promise<void> {
    const { mac } = side
    const before = side.look.categories
    this.noteSameNames(side)
    mac.connection = trouble ?? 'online'
    if (meanwhile)
      mac.whileAnswerIsOnItsWay = async (): Promise<void> => {
        await this.noteWebsite(side.name)
        for (const each of this.macs.values()) await each.refresh()
        try {
          await this.do(meanwhile)
        } catch (error) {
          if (!(error instanceof DoesNotFit) && !isRefusal(error)) throw error
        }
      }
    let ends: string[]
    try {
      ends = await mac.sync()
    } catch (error) {
      if (error instanceof Violation) throw error
      throw new Violation(
        'sync comes to rest',
        `${side.name}: ${String(error)}`,
      )
    } finally {
      mac.connection = 'online'
      mac.whileAnswerIsOnItsWay = null
    }
    if (trouble === 'offline') return
    await this.noteWebsite(side.name)
    side.seenStep = this.step
    side.seen = this.website
    const isComplete = !trouble && ends.at(-1) === 'idle'
    if (!trouble && !isComplete)
      throw new Violation(
        'sync comes to rest',
        `the sync of the ${side.name} ends with "${ends.at(-1)}" although it has a connection. ${mac.serverError ?? 'The website has answered everything'}`,
      )
    await side.refresh()
    this.linkNewCategories(side)
    this.joinSameNames(side, before)
    if (isComplete) {
      side.changedHere.clear()
      this.checkAgreement(side)
    }
  }

  /** Remembers whether a category has a name again that the website still has for an older one. */
  private noteSameNames(side: MacSide): void {
    const { categories } = this.website
    for (const old of categories) {
      const mine = side.find(pathOf(old, categories))
      if (!mine || !side.marks.has(mine.id)) continue
      const isKnownHere = [...side.marks.values()].some((mark) =>
        this.kinship.isSame(mark, this.websiteMark(old.id)),
      )
      if (
        isKnownHere &&
        !this.kinship.isSame(side.markOf(mine.id), this.websiteMark(old.id))
      )
        this.met.add('a name that is used again')
    }
  }

  /** Two categories that got the same name in two places become one, and that one has the name that the person gave. */
  private joinSameNames(side: MacSide, before: readonly ShownCategory[]): void {
    const isGone = (categoryId: string): boolean =>
      !side.look.categories.some(({ id }) => id === categoryId)
    for (const old of before) {
      if (!isGone(old.id)) continue
      // A subcategory becomes a main one when its main category is deleted, and can meet its name there.
      const hasMovedUp = old.parentId !== null && isGone(old.parentId)
      const namesake =
        side.find(old.path) ?? (hasMovedUp ? side.find(old.name) : undefined)
      if (namesake)
        this.kinship.join(side.markOf(old.id), side.markOf(namesake.id))
    }
  }

  /** Categories that came with a sync are the ones with the same name on the other side. */
  private linkNewCategories(side: MacSide): void {
    const { categories } = this.website
    for (const category of categories) {
      const mine = side.find(pathOf(category, categories))
      if (!mine) continue
      const isNewHere = !side.marks.has(mine.id)
      const isNewThere = !this.websiteMarks.has(category.id)
      if (isNewHere) side.marks.set(mine.id, this.websiteMark(category.id))
      else if (isNewThere)
        this.websiteMarks.set(category.id, side.markOf(mine.id))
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
    this.noteLines(before, after, by, side)
    if (side) this.checkDeletions(before, after, side)
  }

  private noteLines(
    before: WebsiteLook,
    after: WebsiteLook,
    by: Device,
    side: MacSide | null,
  ): void {
    for (const old of before.lines) {
      const now = after.lines.find(({ id }) => id === old.id)
      const hasMoved = now?.categoryId !== old.categoryId
      // A line goes along when its category is deleted, and comes back with it. Nobody has chosen that.
      const isChosen =
        side?.changedHere.has(old.id) &&
        after.categories.some(({ id }) => id === old.categoryId)
      const isLeftAlone =
        now?.completedAt === old.completedAt && (!hasMoved || !isChosen)
      if (isLeftAlone) continue
      const last = this.lineChanges.get(old.id)
      if (side && last && last.by !== by && !hasSeen(side, old, last))
        throw new Violation(
          now ? 'a late change asks' : 'a late Undo asks',
          `"${old.title}" was ${last.what} on the ${last.by}. The ${by} did not know that, and has ${now ? 'changed the line' : 'taken the line back'} without a question`,
        )
      for (const other of this.macs.values())
        if (
          other !== side &&
          other.look.finished.some(({ id }) => id === old.id)
        )
          this.met.add('a line that another Mac has changed')
      const what = now ? 'changed' : 'taken back'
      this.lineChanges.set(old.id, { step: this.step, by, what })
    }
    for (const { id } of after.lines)
      if (!before.lines.some((old) => old.id === id))
        this.lineChanges.set(id, { step: this.step, by, what: 'finished' })
  }

  /** A category that somebody has changed elsewhere does not go away because a Mac deletes it late. */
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
    { lines }: WebsiteLook,
    { name, seen }: MacSide,
  ): string | null {
    const known = seen.categories.find(({ id }) => id === category.id)
    if (!known) return null
    if (known.name !== category.name)
      return `it had got this name in the place of "${known.name}"`
    if (known.parentId !== category.parentId && category.parentId !== null)
      return 'it had been moved into another category'
    const line = lines.find(
      ({ id, categoryId }) =>
        categoryId === category.id &&
        this.lineChanges.get(id)?.by !== name &&
        !seen.lines.some((each) => each.id === id),
    )
    return line ? `"${line.title}" had been finished in it` : null
  }

  // Questions and agreement ---------------------------------------------------------------------

  /** Answers everything that a Mac asks.
   * @returns Whether there was a question.
   */
  private async answer(
    side: MacSide,
    answerWith: 'the website' | 'this Mac',
  ): Promise<void> {
    if (!side.look.questions) throw new DoesNotFit()
    const { mac } = side
    const isOurs = answerWith === 'this Mac'
    for (const { id, type, actions } of (await mac.syncDetails()).rows) {
      const wanted = isOurs
        ? (['use-mac-value', 'choose-another-name', 'try-again'] as const)
        : (['keep-dashboard-value', 'try-again'] as const)
      const action = wanted.find((each) => actions.includes(each))
      if (!action) continue
      if (type === 'delete-blocked' && action === 'keep-dashboard-value')
        this.met.add('a deletion that was given up')
      await mac
        .act({
          type: 'syncDetailAction',
          rowId: id,
          action,
          name: `New name ${++this.ids}`,
        })
        .catch((error: unknown) => {
          // An answer before this one can have settled it, or the name is taken by now.
          if (!isRefusal(error)) throw error
        })
    }
    await this.answerLines(side, isOurs)
  }

  private async answerLines(side: MacSide, isOurs: boolean): Promise<void> {
    const { mac } = side
    const { outbox } = await mac.read()
    for (const { state, failure, operation } of Object.values(outbox)) {
      if (state !== 'blocked') continue
      const completionId = operation.completionId
      const { completions } = await mac.read()
      const completion = completions[completionId]
      if (!completion) continue
      const { title, remote, revision } = completion
      if (failure === 'conflict' && remote)
        await mac.act({
          type: 'resolveConflict',
          completionId,
          choice: isOurs ? 'local' : 'server',
          expectedLocalRevision: revision,
          expectedRemoteRevision: remote.revision,
          expectedRemoteCategoryId: remote.categoryId,
        })
      else if (failure === 'dependency')
        await mac.act({ type: 'retrySync', completionId })
      else await mac.move(completionId, 'General')
      await side.refresh()
      const written: Written | undefined = side.written.get(title)
      if (written && written.state !== 'deleted') {
        side.adopt(title)
        this.tellHolders(side, title)
      }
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
      if (!hasAsked && isAtRest) return this.checkNothingWaits()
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

  private checkNothingWaits(): void {
    for (const { name, look } of this.macs.values())
      if (look.unsent)
        throw new Violation(
          'sync comes to rest',
          `the ${name} has ${look.unsent} changes that it never sends, and it does not ask either`,
        )
  }

  /** Compares a Mac with the website right after a complete sync.
   * While the Mac asks, or a note waits for "Move writing", they may differ.
   */
  private checkAgreement(side: MacSide): void {
    const { categories, lines } = this.website
    const { look, name } = side
    if (look.questions || look.categories.some(({ isDeleted }) => isDeleted))
      return
    const there = categories.map((category) => pathOf(category, categories))
    const here = look.categories.map(({ path }) => path)
    if (here.toSorted().join('\n') !== there.toSorted().join('\n'))
      throw new Violation(
        'all agree',
        `after a complete sync the ${name} has the categories ${here.join(', ')}, and the website has ${there.join(', ')}`,
      )
    for (const category of categories) {
      const mine = side.find(pathOf(category, categories))!
      this.kinship.join(side.markOf(mine.id), this.websiteMark(category.id))
    }
    const shown = (line: { title: string; path: string; time: number }) =>
      `"${line.title}" in "${line.path}" at ${new Date(line.time).toISOString()}`
    const pathHere = new Map(look.categories.map(({ id, path }) => [id, path]))
    const pathThere = new Map(
      categories.map((category) => [category.id, pathOf(category, categories)]),
    )
    const thereById = new Map(
      lines.map((line) => [
        line.id,
        shown({
          title: line.title,
          path: pathThere.get(line.categoryId)!,
          time: line.completedAt,
        }),
      ]),
    )
    for (const record of look.finished) {
      const mine = shown({
        title: record.words,
        path: pathHere.get(record.categoryId) ?? 'no category',
        time: record.completedAt,
      })
      const theirs = thereById.get(record.id) ?? 'no such finished line'
      if (mine !== theirs)
        throw new Violation(
          'all agree',
          `after a complete sync the ${name} has ${mine}, and the website has ${theirs}`,
        )
    }
    for (const [words, { state, recordId }] of side.written)
      if (state === 'open' && recordId && thereById.has(recordId))
        throw new Violation(
          'an undone line stays open',
          `"${words}" is open on the ${name}, and the website still counts it after a complete sync`,
        )
  }
}
