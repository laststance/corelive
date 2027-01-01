/**
 * What a person does in the made-up sequences, and how it reads.
 *
 * Each act names its line by the words and its category by the name, never by a number or an id. So an act
 * still means the same when the others around it are left out, and {@link shorten} can do that.
 *
 * @module test/twoMacs/neverLose/acts
 */

import type { Choice } from './answerQuestions'

export type MacName = 'MacBook' | 'Mac mini'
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
  /** The setting "Clear finished lines". It is off at first. */
  | { do: 'clear finished lines'; isOn: boolean }
  | { do: 'sync'; trouble?: Trouble; meanwhile?: Act }
  /** All questions that this Mac asks at the moment. */
  | { do: 'answer'; with: Choice }

type WebsiteAct = CategoryAct | { do: 'take the deletion back' }

export type Act = (
  | (MacAct & { on: MacName })
  | (WebsiteAct & { on: 'website' })
  | { on: 'Mac mini'; do: 'set up'; as: 'a new Mac' | 'a copy of the MacBook' }
  | { on: 'everywhere'; do: 'wait'; days: number }
) & {
  /** Less than a second after the act before. A line that was finished a moment ago is still fresh then. */
  soon?: true
}

/** Where a category stands, in words. */
const place = (inside: Path | null): string =>
  inside === null ? 'as a main category' : `inside "${inside}"`

/** How each act reads, without its device. */
const SENTENCES: {
  [Kind in Act['do']]: (act: Extract<Act, { do: Kind }>) => string
} = {
  write: (act) => `write "${act.words}" in "${act.in}"`,
  change: (act) => `write "${act.to}" in the place of "${act.words}"`,
  'take out': (act) => `delete the line "${act.words}" from its note`,
  finish: (act) => `finish "${act.words}"`,
  undo: (act) => `Undo of "${act.words}"`,
  redo: (act) => `Redo of "${act.words}"`,
  'correct the time': (act) =>
    `correct the time of "${act.words}" to ${act.daysEarlier} days earlier`,
  'move the line': (act) =>
    `move the finished line "${act.words}" to "${act.to}"`,
  make: (act) => `make the category "${act.name}" ${place(act.inside)}`,
  rename: (act) => `rename "${act.category}" to "${act.to}"`,
  place: (act) => `move the category "${act.category}" ${place(act.inside)}`,
  delete: (act) => `delete the category "${act.category}" into "${act.into}"`,
  'take the deletion back': () => 'Undo of the last deletion of a category',
  open: (act) => `open "${act.category}"`,
  'move the writing': (act) =>
    `"Move writing" from "${act.category}", which was deleted elsewhere, into "${act.into}"`,
  'quit and open': () => 'quit CoreLive and open it again',
  'clear finished lines': ({ isOn }) =>
    `turn "Clear finished lines" ${isOn ? 'on' : 'off'}`,
  sync: ({ trouble, meanwhile }) =>
    [
      'sync',
      trouble && `, and the connection has trouble: ${trouble}`,
      meanwhile && `. Before the answer arrives, ${describeAct(meanwhile)}`,
    ]
      .filter(Boolean)
      .join(''),
  answer: (act) => `answer all questions with what ${act.with} has`,
  'set up': (act) => `is set up as ${act.as}`,
  wait: (act) => `${act.days} days go by`,
}

/** Writes an act for a person who reads a failure.
 * @example describeAct({ on: 'MacBook', do: 'finish', words: 'Tea' }) // => 'MacBook: finish "Tea"'
 */
export function describeAct(act: Act): string {
  // The table has one sentence for each kind, and TypeScript cannot follow that the two belong together.
  const describeWork = SENTENCES[act.do] as (act: Act) => string
  return `${act.soon ? 'Right after that, ' : ''}${act.on}: ${describeWork(act)}`
}
