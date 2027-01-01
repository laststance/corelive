/** What CoreLive promises a person about their writing. */
export type Promised =
  /** CoreLive opens with the files as they are on the disk. */
  | 'it opens'
  /** Every word that was written and not deleted stands somewhere. */
  | 'no word is lost'
  | 'nothing stands twice'
  /** A line changes its note, its category or its time only when the person does it. */
  | 'nothing moves by itself'
  /** A category that the person has deleted stays away, unless somebody has changed it elsewhere meanwhile. */
  | 'nothing comes back by itself'
  | 'an undone line stays open'
  /** What was changed elsewhere meanwhile is not replaced without a question. */
  | 'a late change asks'
  | 'a late Undo asks'
  | 'a late deletion asks'
  /** After a sync without a question, the Mac and the website show the same. */
  | 'all have the same categories'
  | 'all have the same finished lines'
  | 'a question takes an answer'
  /** The two versions of a question differ. Nobody can choose between two that are the same. */
  | 'a question has a reason'
  /** A sync ends, and nothing waits for ever. */
  | 'sync comes to rest'
  /** An act is done or refused with a reason. */
  | 'nothing breaks'

/** A promise that a sequence has broken. */
export class Violation extends Error {
  constructor(
    readonly promised: Promised,
    /** What the person sees. */
    readonly seen: string,
  ) {
    super(`${promised}: ${seen}`)
    this.name = 'Violation'
  }
}
