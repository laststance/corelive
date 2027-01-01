/**
 * One Mac of a made-up sequence: what the person wrote on it, what it shows, and whether the two agree.
 *
 * @module test/twoMacs/neverLose/MacSide
 */
import type {
  OfflineCompletion,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { createCategoryHierarchy } from '@corelive/live-editor/categoryHierarchy'

import type { WebsiteLook } from '../Person'
import type { TestMac } from '../TestMac'

import type { MacName } from './acts'
import type { Kinship } from './Kinship'
import { Violation } from './Violation'

/** A category in the list of a Mac. `isDeleted` is one that was deleted elsewhere, and whose note is still here. */
export interface ShownCategory {
  id: string
  path: string
  name: string
  parentId: string | null
  isDefault: boolean
  isDeleted: boolean
}

interface ShownLine {
  rowId: string
  words: string
  isChecked: boolean
  categoryId: string
}

interface ShownRecord {
  id: string
  words: string
  categoryId: string
  completedAt: number
}

/** Everything that a person can reach on a Mac. */
interface MacLook {
  categories: ShownCategory[]
  lines: ShownLine[]
  finished: ShownRecord[]
  recoveryCopies: string[]
  /** The number that the website has for a category, by the id on this Mac. */
  websiteIds: Record<string, number>
  /** What the Mac asks about although both versions are the same. */
  emptyQuestions: string[]
  questions: number
  /** Changes that the website does not have yet. */
  unsent: number
  hasThirdLevel: boolean
  hasRefusedCategory: boolean
}

/** What the person knows about the words that they wrote on this Mac. */
interface Written {
  state:
    | 'open'
    | 'finished'
    /** Deleted by the person. Nothing has to be there any more. */
    | 'deleted'
    /** After a question was answered, it may stand in a note, as a finished line or as a recovery copy. */
    | 'kept somewhere'
  /** The finished line, also after its Undo. */
  recordId?: string
  /** The marks of the categories whose note may have the line. */
  notes: number[]
  /** The marks of the categories in which the finished line may count. */
  places: number[]
  times: number[]
  /** Another Mac has the same line, and the person pressed Undo there. */
  isUndoneElsewhere?: boolean | undefined
}

const CHECKBOX = /^- \[([ x])\] /

/** Builds the name that a person reads for a category.
 * @example pathOf(books, categories) // => 'Work / Books'
 */
export function pathOf<Id>(
  category: { name: string; parentId: Id | null },
  categories: readonly { id: Id; name: string }[],
): string {
  const parent = categories.find(({ id }) => id === category.parentId)
  return parent ? `${parent.name} / ${category.name}` : category.name
}

export class MacSide {
  readonly written = new Map<string, Written>()
  /** The mark of each category that this Mac has or had. */
  readonly marks = new Map<string, number>()
  /** The step of the last complete sync. Only then a Mac hears what became of its finished lines. */
  seenStep = -1
  /** What stood on the website when this Mac last reached it. Every sync begins with the categories. */
  seen: WebsiteLook = { categories: [], lines: [] }
  /** What this Mac showed of a finished line before the person changed it here; since the last sync. */
  readonly changedHere = new Map<string, ShownRecord>()
  /** The marks of the categories that got another name or place here since the last sync, also by an answer. */
  readonly changedCategories = new Set<number>()
  /** The marks of the subcategories of the website into which the person has put another category here. Only a main
   * category can have one, so the person has made them main ones on this Mac. */
  readonly madeMain = new Set<number>()
  /** The ids here of the categories that the person has made on this Mac. */
  readonly madeHere = new Set<string>()
  /** The numbers on the website of the categories that the person has deleted here, as long as the website has them. */
  readonly deletedHere = new Set<number>()
  /** The numbers on the website of those whose place a new category of the person has taken. For the person the old one
   * is deleted, so its subcategories go to the top as with each deletion. */
  readonly replacedHere = new Set<number>()
  /** The numbers on the website of the categories that got another name or place elsewhere since the last sync. */
  readonly changedElsewhere = new Set<number>()
  /** The line that the last Undo opened, for Redo. */
  lastUndone: OfflineCompletion | null = null
  look!: MacLook

  constructor(
    readonly name: MacName,
    readonly mac: TestMac,
    private readonly kinship: Kinship,
  ) {}

  /** Starts CoreLive from the files on the disk, and reads what it shows.
   * @throws {@link Violation} when it cannot open.
   */
  async refresh(): Promise<void> {
    const workspace: OfflineWorkspace = await this.mac
      .readAfterStart()
      .catch((error: unknown) => {
        throw new Violation(
          'it opens',
          `CoreLive on the ${this.name} does not open its files any more (${String(error)})`,
        )
      })
    const { categories, drafts, recoveryCopies, binding } = workspace
    const { outbox, categoryOutbox } = workspace
    // The list of the app leaves out what stands too deep, and then nobody can open that note.
    const known = categories.filter(({ historical }) => !historical)
    const shown = createCategoryHierarchy(known).ordered
    const { rows } = await this.mac.syncDetails()
    const work = await this.mac.service.pendingWork(50)
    this.look = {
      categories: shown.map((category) => ({
        id: category.id,
        path: pathOf(category, categories),
        name: category.name,
        parentId: category.parentId,
        isDefault: category.isDefault,
        isDeleted: category.removed,
      })),
      // A note without a category in the list cannot be opened, so its lines count as lost.
      lines: shown.flatMap(({ id }) =>
        (drafts[id]?.rows ?? [])
          .filter(({ text }) => text !== '')
          .map((row) => ({
            rowId: row.id,
            words: row.text.replace(CHECKBOX, ''),
            isChecked: CHECKBOX.exec(row.text)?.[1] === 'x',
            categoryId: id,
          })),
      ),
      finished: (await this.mac.details()).map(
        ({ id, title, categoryId, completedAt }) => ({
          id,
          words: title,
          categoryId,
          completedAt,
        }),
      ),
      recoveryCopies: recoveryCopies
        .filter(({ restoredTo }) => restoredTo === undefined)
        .map(({ text }) => text),
      websiteIds: binding?.serverCategoryIds ?? {},
      emptyQuestions: [
        ...Object.values(outbox).flatMap(({ failure, operation }) => {
          const line = workspace.completions[operation.completionId]
          const theirs = failure === 'conflict' ? line?.remote : null
          const isSame =
            theirs &&
            line &&
            theirs.title === line.title &&
            theirs.completedAt === line.completedAt &&
            theirs.categoryId === line.categoryId &&
            theirs.cancelled === line.cancelled
          return isSame ? [`"${line.title}"`] : []
        }),
        ...rows
          .filter(
            ({ type, macValue, dashboardValue }) =>
              type === 'conflict' && macValue === dashboardValue,
          )
          .map(({ categoryPath }) => `the category "${categoryPath}"`),
      ],
      questions:
        rows.length +
        Object.values(outbox).filter(({ state }) => state === 'blocked').length,
      unsent:
        work.sendable +
        work.uncertain.length +
        Object.keys(categoryOutbox).length,
      hasThirdLevel: known.some(({ parentId }) => {
        const main = known.find(({ id }) => id === parentId)
        return main !== undefined && main.parentId !== null
      }),
      hasRefusedCategory: Object.values(binding?.declined ?? {}).some(
        (fields) => fields.create?.kind === 'invalid-parent',
      ),
    }
  }

  /** The mark of the category General, which every Mac has from its start. */
  get general(): number {
    return this.markOf(
      this.look.categories.find(({ isDefault }) => isDefault)!.id,
    )
  }

  markOf(categoryId: string): number {
    const known = this.marks.get(categoryId)
    if (known !== undefined) return known
    const mark = this.kinship.create()
    this.marks.set(categoryId, mark)
    return mark
  }

  /** The category with this name, or undefined when the list does not have it. */
  find(path: string, isDeleted = false): ShownCategory | undefined {
    return this.look.categories.find(
      (category) => category.path === path && category.isDeleted === isDeleted,
    )
  }

  line(words: string): ShownLine | undefined {
    return this.look.lines.find((line) => line.words === words)
  }

  record(words: string): ShownRecord | undefined {
    return this.look.finished.find((record) => record.words === words)
  }

  /** Remembers what this Mac showed of a finished line before the person changed it here. */
  noteOwnChange(shown: ShownRecord): void {
    if (!this.changedHere.has(shown.id)) this.changedHere.set(shown.id, shown)
  }

  /**
   * Remembers what the person has just done with a line, for all checks that follow.
   * @param wanted - What has to be true now. Without it, the person takes what the Mac shows after an answer.
   * @example side.expect('Tea', { state: 'finished', categoryId: work.id })
   */
  expect(
    words: string,
    wanted: {
      state?: 'open' | 'finished'
      categoryId?: string
      completedAt?: number
    } = {},
  ): void {
    const line = this.line(words)
    const record = this.record(words)
    const before = this.written.get(words)
    const shown = record ? 'finished' : line ? 'open' : 'kept somewhere'
    const categoryId = wanted.categoryId ?? record?.categoryId
    const recordId = record?.id ?? before?.recordId
    this.written.set(words, {
      state: wanted.state ?? shown,
      recordId,
      isUndoneElsewhere:
        before?.recordId === recordId && before?.isUndoneElsewhere,
      notes: line ? [this.markOf(line.categoryId)] : (before?.notes ?? []),
      places: record && categoryId ? [this.markOf(categoryId)] : [],
      times: record ? [wanted.completedAt ?? record.completedAt] : [],
    })
  }

  /** Looks at every word that the person wrote on this Mac.
   * @throws {@link Violation} at the first one that is not as the person left it.
   */
  checkWriting(): void {
    for (const [words, written] of this.written) this.checkWords(words, written)
  }

  private checkWords(words: string, written: Written): void {
    const lines = this.look.lines.filter((line) => line.words === words)
    const records = this.look.finished.filter((each) => each.words === words)
    const has = `"${words}" on the ${this.name}`
    if (records.length > 1)
      throw new Violation(
        'nothing stands twice',
        `${has} counts as ${records.length} finished lines`,
      )
    if (written.state === 'deleted') {
      if (lines.length)
        throw new Violation(
          'nothing moves by itself',
          `${has} is back in a note, and the person had deleted it`,
        )
      return
    }
    if (lines.length > 1)
      throw new Violation(
        'nothing stands twice',
        `${has} stands in the notes ${lines.length} times`,
      )
    const isKept = this.look.recoveryCopies.some((text) =>
      text.split('\n').some((line) => line.replace(CHECKBOX, '') === words),
    )
    const [line] = lines
    const [record] = records
    if (!line && !record && !isKept && !written.isUndoneElsewhere)
      throw new Violation(
        'no word is lost',
        `${has} stands in no note, no finished line and no recovery copy`,
      )
    if (
      written.state === 'finished' &&
      !(written.isUndoneElsewhere && !record)
    ) {
      if (!record)
        throw new Violation(
          'no word is lost',
          `${has} is no finished line any more, and nobody has pressed Undo`,
        )
      this.checkRecord(has, written, record)
      if (line && !line.isChecked)
        throw new Violation(
          'nothing stands twice',
          `${has} is a finished line and an open one at the same time`,
        )
    }
    if (written.state === 'open' && (record || line?.isChecked))
      throw new Violation(
        'an undone line stays open',
        `${has} is finished, and the person left it open`,
      )
    if (line) this.checkNote(has, written, line)
  }

  private checkNote(has: string, { notes }: Written, line: ShownLine): void {
    const note = this.look.categories.find(({ id }) => id === line.categoryId)!
    // The note of a category that was deleted elsewhere waits for "Move writing".
    if (note.isDeleted) return
    if (!this.kinship.leadsTo(notes, this.markOf(note.id), this.general))
      throw new Violation(
        'nothing moves by itself',
        `${has} stands in the note of "${note.path}", and nobody has put it there`,
      )
  }

  private checkRecord(
    has: string,
    { places, times }: Written,
    record: ShownRecord,
  ): void {
    const category = this.look.categories.find(
      ({ id }) => id === record.categoryId,
    )
    if (!category)
      throw new Violation(
        'nothing moves by itself',
        `${has} is finished in a category that the list does not have`,
      )
    if (!this.kinship.leadsTo(places, this.markOf(category.id), this.general))
      throw new Violation(
        'nothing moves by itself',
        `${has} counts in "${category.path}", and nobody has put it there`,
      )
    if (!times.includes(record.completedAt))
      throw new Violation(
        'nothing moves by itself',
        `${has} has another time, and nobody has corrected it`,
      )
  }
}
