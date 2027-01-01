/**
 * Faults that have an Issue and are not repaired yet. The sequences go on when they meet one.
 *
 * Each has the shortest way to it. When that way breaks no promise any more, a test fails and asks to take the
 * entry out, so that the fault cannot come back unseen.
 *
 * @module test/twoMacs/neverLose/knownFaults
 */
import type { Act } from './acts'
import type { Fault } from './runSequence'

interface KnownFault {
  issue: number
  what: string
  /** Whether a fault is this one. It names as little as it can, so that a new fault does not hide behind it. */
  isIt: (fault: Fault) => boolean
  acts: readonly Act[]
}

const makeWork: Act = {
  on: 'MacBook',
  do: 'make',
  name: 'Work',
  inside: null,
}
const syncMacBook: Act = { on: 'MacBook', do: 'sync' }

export const KNOWN_FAULTS: readonly KnownFault[] = [
  {
    issue: 370,
    what: 'a category that gets an old name again melts into the old one',
    isIt: ({ signs, violation }) =>
      signs.has('a name that is used again') &&
      [
        'it opens',
        'no word is lost',
        'nothing moves by itself',
        'all agree',
      ].includes(violation.promised),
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
    issue: 364,
    what: 'a late deletion takes a category that was changed elsewhere',
    isIt: ({ violation }) => violation.promised === 'a late deletion asks',
    acts: [
      makeWork,
      syncMacBook,
      { on: 'website', do: 'rename', category: 'Work', to: 'Home' },
      { on: 'MacBook', do: 'delete', category: 'Work', into: 'General' },
      syncMacBook,
    ],
  },
  {
    issue: 384,
    what: 'a new subcategory leaves the list when its main category was moved meanwhile',
    isIt: ({ signs, violation }) =>
      signs.has('a third level') &&
      ['no word is lost', 'all agree', 'nothing moves by itself'].includes(
        violation.promised,
      ),
    acts: [
      makeWork,
      syncMacBook,
      { on: 'MacBook', do: 'make', name: 'Books', inside: 'Work' },
      { on: 'MacBook', do: 'write', words: 'Milk', in: 'Work / Books' },
      { on: 'website', do: 'place', category: 'Work', inside: 'General' },
      syncMacBook,
    ],
  },
]
