/**
 * What a person does in the made-up sequences, and how it reads.
 *
 * Each act names its line by the words and its category by the name, never by a number or an id. So an act
 * still means the same when the others around it are left out, and {@link shorten} can do that.
 *
 * @module test/twoMacs/neverLose/acts
 */

export const MACS = ['MacBook', 'Mac mini'] as const
export type MacName = (typeof MACS)[number]
export type Device = MacName | 'website'

/** A name like `Work`, or `Work / Books` for a subcategory. */
type Path = string

/** What can go wrong with the connection of one sync. */
export type Trouble =
  | 'offline'
  | 'answers get lost'
  | 'changes get lost'
  | 'breaks before the lines'

type LineAct =
  | { do: 'write'; words: string; in: Path }
  | { do: 'change'; words: string; to: string }
  | { do: 'take out'; words: string }
  | { do: 'finish'; words: string }
  | { do: 'undo'; words: string }
  | { do: 'redo'; words: string }
  | { do: 'correct the time'; words: string; daysEarlier: number }
  | { do: 'move the line'; words: string; to: Path }

export type CategoryAct =
  | { do: 'make'; name: string; inside: Path | null }
  | { do: 'rename'; category: Path; to: string }
  | { do: 'place'; category: Path; inside: Path | null }
  | { do: 'delete'; category: Path; into: Path }

type MacAct =
  | LineAct
  | CategoryAct
  | { do: 'open'; category: Path }
  /** For a category that was deleted elsewhere, and whose note is still here. */
  | { do: 'move the writing'; category: Path; into: Path }
  | { do: 'quit and open' }
  | { do: 'sync'; trouble?: Trouble; meanwhile?: Act }
  /** All questions that this Mac asks at the moment. */
  | { do: 'answer'; with: 'the website' | 'this Mac' }

type WebsiteAct = CategoryAct | { do: 'take the deletion back' }

export type Act =
  | (MacAct & { on: MacName })
  | (WebsiteAct & { on: 'website' })
  | { on: 'Mac mini'; do: 'set up'; as: 'a new Mac' | 'a copy of the MacBook' }
  | { on: 'everywhere'; do: 'wait'; days: number }

/** Where a category stands, in words. */
const place = (inside: Path | null): string =>
  inside === null ? 'as a main category' : `inside "${inside}"`

/** Writes an act as a sentence without its device. */
function describeWork(act: Act): string {
  switch (act.do) {
    case 'write':
      return `write "${act.words}" in "${act.in}"`
    case 'change':
      return `write "${act.to}" in the place of "${act.words}"`
    case 'take out':
      return `delete the line "${act.words}" from its note`
    case 'finish':
      return `finish "${act.words}"`
    case 'undo':
      return `Undo of "${act.words}"`
    case 'redo':
      return `Redo of "${act.words}"`
    case 'correct the time':
      return `correct the time of "${act.words}" to ${act.daysEarlier} days earlier`
    case 'move the line':
      return `move the finished line "${act.words}" to "${act.to}"`
    case 'make':
      return `make the category "${act.name}" ${place(act.inside)}`
    case 'rename':
      return `rename "${act.category}" to "${act.to}"`
    case 'place':
      return `move the category "${act.category}" ${place(act.inside)}`
    case 'delete':
      return `delete the category "${act.category}" into "${act.into}"`
    case 'take the deletion back':
      return 'Undo of the last deletion of a category'
    case 'open':
      return `open "${act.category}"`
    case 'move the writing':
      return `"Move writing" from "${act.category}", which was deleted elsewhere, into "${act.into}"`
    case 'quit and open':
      return 'quit CoreLive and open it again'
    case 'sync': {
      const how = act.trouble
        ? `, and the connection has trouble: ${act.trouble}`
        : ''
      const during = act.meanwhile
        ? `. Before the answer arrives, ${describeAct(act.meanwhile)}`
        : ''
      return `sync${how}${during}`
    }
    case 'answer':
      return `answer all questions with what ${act.with} has`
    case 'set up':
      return `is set up as ${act.as}`
    case 'wait':
      return `${act.days} days go by`
  }
}

/** Writes an act for a person who reads a failure.
 * @example describeAct({ on: 'MacBook', do: 'finish', words: 'Tea' }) // => 'MacBook: finish "Tea"'
 */
export function describeAct(act: Act): string {
  return `${act.on}: ${describeWork(act)}`
}
