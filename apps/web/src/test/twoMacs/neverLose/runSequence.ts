/**
 * Runs made-up sequences, and finds the shortest one that still breaks a promise.
 *
 * @module test/twoMacs/neverLose/runSequence
 */
import { describeAct, type Act } from './acts'
import { createRandom } from './createRandom'
import { makeAct, makeHabits, PEOPLE } from './makeAct'
import { Violation } from './Violation'
import { World, type Sign } from './World'

/** Long enough for a fault that needs a deletion, a new name and two syncs, and short enough to shorten. */
const ACTS = 24

/** The pool of the website has five connections. More people than this would only wait for each other. */
const AT_ONCE = 5

/** A broken promise with everything that led to it. */
export interface Fault {
  violation: Violation
  acts: Act[]
  signs: ReadonlySet<Sign>
}

/** Does acts with a new person until a promise breaks.
 * @param next - Gives the next act, or null at the end.
 * @returns The fault, or null when everything is as promised, also after all Macs have synced.
 */
async function live(next: (world: World) => Act | null): Promise<Fault | null> {
  const world = await World.start()
  const acts: Act[] = []
  const faultOf = (violation: Violation): Fault => ({
    violation,
    acts,
    signs: world.signs,
  })
  try {
    for (let act = next(world); act; act = next(world)) {
      acts.push(act)
      if ((await world.perform(act)) === 'does not fit') acts.pop()
    }
    await world.settle()
    return null
  } catch (error) {
    return faultOf(
      error instanceof Violation
        ? error
        : new Violation('nothing breaks', String(error)),
    )
  } finally {
    await world.end()
  }
}

/** Does the same acts again with another person.
 * @example await repeat(fault.acts) // => the same fault
 */
export async function repeat(acts: readonly Act[]): Promise<Fault | null> {
  let index = 0
  return live(() => acts[index++] ?? null)
}

/** Makes up a sequence from a seed and does it.
 * @example await runSeed(7) // => null, or the fault that seed 7 always finds
 */
export async function runSeed(seed: number): Promise<Fault | null> {
  const random = createRandom(seed)
  const devices = PEOPLE[seed % PEOPLE.length]!
  const habits = makeHabits(random)
  // Every person has used CoreLive for a moment before.
  const start: Act[] = [
    { on: 'MacBook', do: 'make', name: 'Work', inside: null },
    { on: 'MacBook', do: 'write', words: 'Tea', in: 'Work' },
    { on: 'MacBook', do: 'sync' },
  ]
  let count = 0
  return live((world) => {
    if (count < start.length) return start[count++]!
    return count++ < ACTS + start.length
      ? makeAct(world, devices, habits, random)
      : null
  })
}

/** Works through a list with a few things at once, as the connections of the database allow.
 * @example const faults = await fewAtOnce([1, 2, 3], runSeed)
 */
export async function fewAtOnce<Item, Result>(
  items: readonly Item[],
  work: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = []
  const waiting = [...items.entries()]
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let turn = waiting.shift(); turn; turn = waiting.shift())
        results[turn[0]] = await work(turn[1])
    }),
  )
  return results
}

/**
 * Leaves out as many acts as it can while the same promise still breaks.
 *
 * It tries large parts first and single acts last. What can go alone mostly can go together too.
 * @returns The shortest fault. None of its acts can be left out.
 * @example (await shorten(fault)).acts.length // => 5
 */
export async function shorten(fault: Fault): Promise<Fault> {
  const attempt = async (acts: readonly Act[]): Promise<Fault | null> => {
    const found = await repeat(acts)
    return found?.violation.promised === fault.violation.promised ? found : null
  }
  let best = fault
  let size = Math.ceil(best.acts.length / 2)
  while (size > 0) {
    const { acts } = best
    const parts = Array.from(
      { length: Math.ceil(acts.length / size) },
      (_, part) => part * size,
    )
    const without = (starts: readonly number[]): Act[] =>
      acts.filter((_, index) =>
        starts.every((start) => index < start || index >= start + size),
      )
    const found = await fewAtOnce(parts, async (start) =>
      attempt(without([start])),
    )
    const removable = parts.filter((_, part) => found[part])
    const first = found.find((each) => each !== null)
    if (first)
      best =
        (removable.length > 1 && (await attempt(without(removable)))) || first
    else size = size === 1 ? 0 : Math.ceil(size / 2)
  }
  // A fault that also comes without haste is easier to follow.
  for (const [index, { soon, ...act }] of best.acts.entries())
    if (soon) best = (await attempt(best.acts.with(index, act))) ?? best
  // An act inside a sync goes alone.
  for (const [index, act] of best.acts.entries())
    if (act.do === 'sync' && act.meanwhile)
      best =
        (await attempt(best.acts.with(index, { on: act.on, do: 'sync' }))) ??
        best
  return best
}

/** Writes a fault for the person who has to repair it.
 * @param seed - Of the sequence that has found it.
 * @example console.error(describeFault(fault, 7))
 */
export function describeFault(
  { acts, violation }: Fault,
  seed?: number,
): string {
  return [
    `Broken promise: ${violation.promised}`,
    violation.seen,
    '',
    ...acts.map((act, index) => `${index + 1}. ${describeAct(act)}`),
    '',
    ...(seed === undefined
      ? []
      : [`The same again: NEVER_LOSE_SEED=${seed} pnpm test:never-lose`]),
    `The same acts for knownFaults.ts: ${JSON.stringify(acts)}`,
  ].join('\n')
}
