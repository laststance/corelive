/**
 * Sequences that are worth doing each time: faults that are not repaired yet, and cases that once went wrong.
 *
 * Each fault has an Issue and the shortest way to it, and the made-up sequences go on when they meet it. When that
 * way breaks no promise any more, a test fails and asks to move it from {@link KNOWN_FAULTS} to {@link KEPT}.
 *
 * @module test/twoMacs/neverLose/knownFaults
 */
import type { Act } from './acts'
import type { Fault } from './runSequence'
import type { Promised } from './Violation'
import type { Sign } from './World'

interface KnownFault {
  issue: number
  what: string
  /** The promises that it breaks, and what was there on the way. Any one of each makes a fault this one. */
  promised: readonly Promised[]
  signs?: readonly Sign[]
  acts: readonly Act[]
}

/** Whether a fault is a known one. An entry says as little as it can, or a new fault could hide behind it.
 * @example KNOWN_FAULTS.find((known) => isKnown(fault, known))?.issue // => 364
 */
export function isKnown(
  { violation, signs }: Fault,
  known: Pick<KnownFault, 'promised' | 'signs'>,
): boolean {
  return (
    known.promised.includes(violation.promised) &&
    (!known.signs || known.signs.some((sign) => signs.has(sign)))
  )
}

const makeWork: Act = {
  on: 'MacBook',
  do: 'make',
  name: 'Work',
  inside: null,
}
const syncMacBook: Act = { on: 'MacBook', do: 'sync' }

/** "Tea" goes from "Home" to "Work" with the first deletion, and the second one waits for the next sync. */
const deleteHomeAndThenWork: readonly Act[] = [
  makeWork,
  { on: 'MacBook', do: 'make', name: 'Home', inside: null },
  { on: 'MacBook', do: 'write', words: 'Tea', in: 'Home' },
  { on: 'MacBook', do: 'finish', words: 'Tea' },
  syncMacBook,
  { on: 'MacBook', do: 'delete', category: 'Home', into: 'Work' },
  syncMacBook,
  { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
]

export const KNOWN_FAULTS: readonly KnownFault[] = [
  {
    issue: 364,
    what: 'a late deletion takes a category in which another Mac has just finished a line',
    promised: ['a late deletion asks'],
    acts: [
      makeWork,
      syncMacBook,
      { on: 'Mac mini', do: 'set up', as: 'a new Mac' },
      { on: 'Mac mini', do: 'sync' },
      { on: 'Mac mini', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'Mac mini', do: 'finish', words: 'Tea' },
      { on: 'Mac mini', do: 'sync' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
    ],
  },
  {
    issue: 364,
    what: 'a late Undo takes a line back that was moved elsewhere',
    promised: ['a late Undo asks'],
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'General' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'Mac mini', do: 'set up', as: 'a copy of the MacBook' },
      { on: 'Mac mini', do: 'move the line', words: 'Tea', to: 'Work' },
      { on: 'Mac mini', do: 'sync' },
      { on: 'MacBook', do: 'undo', words: 'Tea' },
      syncMacBook,
    ],
  },
  {
    issue: 364,
    what: 'the second try after a deleted category replaces a choice that was made elsewhere',
    promised: ['a late change asks'],
    acts: [
      makeWork,
      { on: 'MacBook', do: 'make', name: 'Garden', inside: null },
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'Mac mini', do: 'set up', as: 'a copy of the MacBook' },
      { on: 'MacBook', do: 'move the line', words: 'Tea', to: 'Garden' },
      { on: 'Mac mini', do: 'move the line', words: 'Tea', to: 'General' },
      { on: 'Mac mini', do: 'sync' },
      { on: 'website', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
    ],
  },
  {
    issue: 389,
    what: 'Undo on a copied Mac does not reach a line that was not sent yet',
    promised: ['an undone line stays open'],
    signs: ['a copy of lines that were not sent yet'],
    acts: [
      { on: 'MacBook', do: 'write', words: 'Rent', in: 'General' },
      { on: 'MacBook', do: 'finish', words: 'Rent' },
      { on: 'Mac mini', do: 'set up', as: 'a copy of the MacBook' },
      { on: 'Mac mini', do: 'undo', words: 'Rent' },
    ],
  },
  {
    issue: 395,
    what: 'Details asks for the category of a line that was undone, and takes no answer',
    promised: ['a question takes an answer'],
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      syncMacBook,
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      { on: 'MacBook', do: 'sync', trouble: 'changes get lost' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'MacBook', do: 'undo', words: 'Tea' },
    ],
  },
  {
    issue: 366,
    what: 'a Mac never hears of a change of a line that it has settled',
    promised: [
      'all have the same finished lines',
      'an undone line stays open',
      'nothing moves by itself',
    ],
    signs: [
      'the Undo of a deletion on the website',
      'a category that was deleted in two places',
      'a line that another Mac has changed',
    ],
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'website', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
      { on: 'website', do: 'take the deletion back' },
    ],
  },
  {
    issue: 366,
    what: 'a Mac never hears that a line went with a deletion, whose category came back',
    promised: ['all have the same finished lines'],
    signs: ['a line that went with a deletion which was taken back'],
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      syncMacBook,
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
      { on: 'Mac mini', do: 'set up', as: 'a copy of the MacBook' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'Mac mini', do: 'rename', category: 'Work', to: 'Home' },
      { on: 'Mac mini', do: 'sync' },
    ],
  },
  {
    issue: 477,
    promised: ['a question has a reason'],
    what: 'an older line is put back by hand, where the website has it again',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'website', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
      { on: 'website', do: 'take the deletion back' },
      { on: 'MacBook', do: 'sync' },
      { on: 'MacBook', do: 'move the line', words: 'Tea', to: 'Work' },
      syncMacBook,
    ],
  },
  {
    issue: 477,
    promised: ['a question has a reason'],
    what: 'a fresh line follows its writing into a category that the website has brought back',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Milk', in: 'Work' },
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      syncMacBook,
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      { ...syncMacBook, soon: true },
      {
        on: 'website',
        do: 'delete',
        category: 'Work',
        into: 'General',
        soon: true,
      },
      { ...syncMacBook, soon: true },
      { on: 'website', do: 'take the deletion back', soon: true },
      { ...syncMacBook, soon: true },
      {
        on: 'MacBook',
        do: 'move the writing',
        category: 'Work',
        into: 'Work',
        soon: true,
      },
      { ...syncMacBook, soon: true },
    ],
  },
]

/** Every promise is kept in these. Chance alone would bring them too seldom. */
export const KEPT: readonly { what: string; acts: readonly Act[] }[] = [
  {
    what: 'two categories become one under a name that is changed right after',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Garden', inside: null },
      { on: 'website', do: 'rename', category: 'Work', to: 'Garden' },
      { on: 'MacBook', do: 'write', words: 'Milk', in: 'Garden' },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
      { on: 'MacBook', do: 'rename', category: 'Garden', to: 'Books' },
    ],
  },
  {
    what: 'a category gets another name, and a new one gets its old name (#370)',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Books' },
      { on: 'MacBook', do: 'make', name: 'Work', inside: 'Books' },
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Report', in: 'Work' },
      syncMacBook,
    ],
  },
  {
    what: 'the website deletes the open category into one that is deleted here (#370)',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'make', name: 'Books', inside: null },
      syncMacBook,
      { on: 'website', do: 'delete', category: 'Books', into: 'Work' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
    ],
  },
  {
    what: 'a category is deleted and made again with the same name (#370)',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Report', in: 'Work' },
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
    ],
  },
  {
    what: 'the website gives a category the name that a new one on the Mac has',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      syncMacBook,
      { on: 'website', do: 'rename', category: 'Work', to: 'Home' },
      { on: 'MacBook', do: 'make', name: 'Home', inside: null },
      { on: 'MacBook', do: 'write', words: 'Rent', in: 'Home' },
    ],
  },
  {
    what: 'a subcategory meets a main category with its name when its own main category is deleted',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Garden', inside: 'Work' },
      { on: 'MacBook', do: 'write', words: 'Rent', in: 'Work / Garden' },
      { on: 'Mac mini', do: 'set up', as: 'a new Mac' },
      { on: 'Mac mini', do: 'sync' },
      { on: 'Mac mini', do: 'make', name: 'Garden', inside: null },
      { on: 'Mac mini', do: 'delete', category: 'Work', into: 'General' },
      { on: 'Mac mini', do: 'sync' },
    ],
  },
  {
    what: 'a subcategory comes from the website after its main category was deleted here',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      syncMacBook,
      { on: 'website', do: 'make', name: 'Home', inside: 'Work' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      { on: 'MacBook', do: 'move the line', words: 'Tea', to: 'Home' },
    ],
  },
  {
    what: 'the answer to a finished line gets lost, and the line is taken back and finished again',
    acts: [
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'General' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
      { on: 'MacBook', do: 'undo', words: 'Tea' },
      syncMacBook,
      { on: 'MacBook', do: 'redo', words: 'Tea' },
    ],
  },
  {
    what: 'a new subcategory goes into one that has just become a main category (#388)',
    acts: [
      { on: 'MacBook', do: 'make', name: 'Home', inside: 'General' },
      syncMacBook,
      { on: 'MacBook', do: 'place', category: 'General / Home', inside: null },
      { on: 'MacBook', do: 'make', name: 'Work', inside: 'Home' },
      syncMacBook,
    ],
  },
  {
    what: 'an old category goes into the new one that has its old name (#420)',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Garden' },
      makeWork,
      { on: 'MacBook', do: 'place', category: 'Garden', inside: 'Work' },
      { on: 'MacBook', do: 'write', words: 'Report', in: 'Work' },
      syncMacBook,
    ],
  },
  {
    what: 'two categories trade their name and their place in one sync (#420)',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Garden' },
      { on: 'MacBook', do: 'place', category: 'Garden', inside: 'General' },
      makeWork,
      {
        on: 'MacBook',
        do: 'place',
        category: 'General / Garden',
        inside: 'Work',
      },
      { on: 'MacBook', do: 'rename', category: 'Work / Garden', to: 'Work' },
      { on: 'MacBook', do: 'write', words: 'Milk', in: 'Work' },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Garden' },
    ],
  },
  {
    what: 'a new subcategory loses its main category, because that one went into another one meanwhile (#384)',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Books', inside: 'Work' },
      { on: 'MacBook', do: 'write', words: 'Milk', in: 'Work / Books' },
      { on: 'website', do: 'place', category: 'Work', inside: 'General' },
      syncMacBook,
    ],
  },
  {
    what: 'a late deletion meets a category with another name, which comes back (#364)',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'website', do: 'rename', category: 'Work', to: 'Home' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
    ],
  },
  {
    what: 'a category that is deleted here and gets another name elsewhere comes back with its older lines (#390)',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'website', do: 'rename', category: 'Work', to: 'Garden' },
      syncMacBook,
    ],
  },
  {
    what: 'the website cannot delete a category, because its new subcategory meets a new one here (#390)',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Home', inside: null },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'website', do: 'make', name: 'Home', inside: 'Work' },
    ],
  },
  {
    what: 'the answers to a deletion into a new category get lost, and its subcategory stays in it until then',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Garden', inside: 'Work' },
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Books', inside: 'General' },
      {
        on: 'MacBook',
        do: 'delete',
        category: 'Work',
        into: 'General / Books',
      },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
    ],
  },
  {
    what: 'two Macs give a category the same name, and one of them deletes it before it knows (#390)',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      syncMacBook,
      { on: 'Mac mini', do: 'set up', as: 'a copy of the MacBook' },
      { on: 'Mac mini', do: 'finish', words: 'Tea' },
      { on: 'Mac mini', do: 'sync' },
      { on: 'Mac mini', do: 'rename', category: 'Work', to: 'Books' },
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Books' },
      { on: 'Mac mini', do: 'delete', category: 'Books', into: 'General' },
    ],
  },
  {
    what: 'a category that took the lines of another one comes back with both (#390)',
    acts: [
      ...deleteHomeAndThenWork,
      { on: 'website', do: 'rename', category: 'Work', to: 'Garden' },
      syncMacBook,
    ],
  },
  {
    what: 'a category that came back is deleted again, and gets one more name elsewhere (#390)',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'website', do: 'rename', category: 'Work', to: 'Garden' },
      syncMacBook,
      { on: 'MacBook', do: 'delete', category: 'Garden', into: 'General' },
      { on: 'website', do: 'rename', category: 'Garden', to: 'Home' },
      syncMacBook,
    ],
  },
  {
    what: 'the website deletes a category that came back (#390)',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'website', do: 'rename', category: 'Work', to: 'Garden' },
      syncMacBook,
      { on: 'website', do: 'delete', category: 'Garden', into: 'General' },
      syncMacBook,
    ],
  },
  {
    what: 'a category comes back, and its subcategory has one of its own by then',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'make', name: 'Books', inside: 'Work' },
      { on: 'MacBook', do: 'make', name: 'Reading', inside: null },
      syncMacBook,
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      { on: 'MacBook', do: 'place', category: 'Reading', inside: 'Books' },
      { on: 'website', do: 'rename', category: 'Work', to: 'Garden' },
      syncMacBook,
    ],
  },
  {
    what: 'three categories are deleted, each into the next one, and two of them come back (#390)',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'make', name: 'Home', inside: null },
      { on: 'MacBook', do: 'make', name: 'Garden', inside: null },
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Home' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'MacBook', do: 'delete', category: 'Home', into: 'Work' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'Garden' },
      { on: 'MacBook', do: 'delete', category: 'Garden', into: 'General' },
      { on: 'website', do: 'rename', category: 'Work', to: 'Books' },
      { on: 'website', do: 'rename', category: 'Garden', to: 'Reading' },
      syncMacBook,
    ],
  },
  {
    what: 'finished lines go through a category that was never sent, and the next one comes back (#390)',
    acts: [
      { on: 'MacBook', do: 'make', name: 'Home', inside: null },
      { on: 'MacBook', do: 'make', name: 'Garden', inside: null },
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Home' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Books', inside: null },
      { on: 'MacBook', do: 'delete', category: 'Home', into: 'Books' },
      { on: 'MacBook', do: 'delete', category: 'Books', into: 'Garden' },
      { on: 'MacBook', do: 'delete', category: 'Garden', into: 'General' },
      { on: 'website', do: 'rename', category: 'Garden', to: 'Reading' },
      syncMacBook,
    ],
  },
  {
    what: 'one Mac renames and moves categories and deletes them, and the answers get lost on the way',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'make', name: 'Books', inside: 'Work' },
      { on: 'MacBook', do: 'make', name: 'Home', inside: null },
      syncMacBook,
      { on: 'MacBook', do: 'rename', category: 'Home', to: 'Garden' },
      { on: 'MacBook', do: 'place', category: 'Work / Books', inside: null },
      { on: 'MacBook', do: 'sync', trouble: 'answers get lost' },
      { on: 'MacBook', do: 'delete', category: 'Garden', into: 'General' },
      { on: 'MacBook', do: 'delete', category: 'Books', into: 'Work' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
    ],
  },
  {
    what: 'a new category takes the place of the old one of its name, in which another Mac has just made one',
    acts: [
      { on: 'MacBook', do: 'make', name: 'Work', inside: null },
      { on: 'MacBook', do: 'sync' },
      { on: 'Mac mini', do: 'set up', as: 'a copy of the MacBook' },
      { on: 'MacBook', do: 'make', name: 'Work', inside: 'Work' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'Work / Work' },
      { on: 'Mac mini', do: 'make', name: 'Books', inside: 'Work' },
      { on: 'Mac mini', do: 'sync' },
    ],
  },
  {
    what: 'a new category takes the place of the old one of its name, in which the website has just made one',
    acts: [
      { on: 'MacBook', do: 'sync' },
      { on: 'website', do: 'make', name: 'Books', inside: null },
      { on: 'MacBook', do: 'sync' },
      { on: 'website', do: 'make', name: 'Garden', inside: 'Books' },
      { on: 'MacBook', do: 'make', name: 'Books', inside: 'Books' },
      { on: 'MacBook', do: 'delete', category: 'Books', into: 'Books / Books' },
    ],
  },
  {
    what: 'a category goes into a new one of its name, which needs another name first',
    acts: [
      { on: 'MacBook', do: 'make', name: 'Work', inside: null },
      { on: 'MacBook', do: 'sync' },
      { on: 'MacBook', do: 'place', category: 'Work', inside: 'General' },
      { on: 'MacBook', do: 'make', name: 'Work', inside: null },
      {
        on: 'MacBook',
        do: 'place',
        category: 'General / Work',
        inside: 'Work',
      },
      { on: 'MacBook', do: 'sync' },
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Books' },
    ],
  },
  {
    what: 'a category is moved and renamed while its old names are used again, and the Mac asks',
    acts: [
      { on: 'MacBook', do: 'make', name: 'Work', inside: null },
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Garden' },
      {
        on: 'MacBook',
        do: 'sync',
        meanwhile: {
          on: 'MacBook',
          do: 'place',
          category: 'Garden',
          inside: 'General',
        },
      },
      {
        on: 'MacBook',
        do: 'place',
        category: 'General / Garden',
        inside: null,
      },
      { on: 'MacBook', do: 'rename', category: 'Garden', to: 'Books' },
      { on: 'MacBook', do: 'make', name: 'Books', inside: 'General' },
      { on: 'MacBook', do: 'make', name: 'Garden', inside: null },
      { on: 'MacBook', do: 'sync' },
      { on: 'MacBook', do: 'rename', category: 'Garden', to: 'Work' },
    ],
  },
  {
    what: 'the website cannot delete a category with a finished line, and the person keeps it',
    acts: [
      { on: 'MacBook', do: 'make', name: 'Work', inside: null },
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'finish', words: 'Tea' },
      { on: 'MacBook', do: 'sync' },
      { on: 'website', do: 'make', name: 'Home', inside: 'Work' },
      { on: 'website', do: 'make', name: 'Home', inside: null },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
    ],
  },
  {
    what: 'a line stays in the category that the person has chosen for it, when its deleted one comes back',
    acts: [
      { on: 'MacBook', do: 'make', name: 'Work', inside: null },
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      { on: 'MacBook', do: 'sync' },
      { on: 'Mac mini', do: 'set up', as: 'a copy of the MacBook' },
      { on: 'Mac mini', do: 'finish', words: 'Tea' },
      { on: 'Mac mini', do: 'sync' },
      { on: 'MacBook', do: 'rename', category: 'Work', to: 'Books' },
      { on: 'Mac mini', do: 'delete', category: 'Work', into: 'General' },
      {
        on: 'Mac mini',
        do: 'move the line',
        words: 'Tea',
        to: 'General',
      },
    ],
  },
  {
    what: 'a line stays where the person has put it, when the second of two deletions is taken back',
    acts: [
      ...deleteHomeAndThenWork,
      { on: 'MacBook', do: 'move the line', words: 'Tea', to: 'General' },
      { on: 'website', do: 'rename', category: 'Work', to: 'Garden' },
      syncMacBook,
    ],
  },
  {
    what: 'a category with writing that the website has deleted stands in one that goes into another one',
    acts: [
      makeWork,
      { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
      syncMacBook,
      { on: 'website', do: 'delete', category: 'Work', into: 'General' },
      { on: 'MacBook', do: 'make', name: 'Garden', inside: null },
      { on: 'MacBook', do: 'place', category: 'Work', inside: 'Garden' },
      { on: 'MacBook', do: 'sync', trouble: 'breaks before the lines' },
      { on: 'website', do: 'place', category: 'Garden', inside: 'General' },
    ],
  },
]
