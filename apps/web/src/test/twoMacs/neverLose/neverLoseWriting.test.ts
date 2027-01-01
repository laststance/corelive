// @vitest-environment node
/**
 * Made-up sequences of what people do with CoreLive, with the real files, commands, sync loop and server
 * procedures. No word may be lost in any of them (#378). `pnpm test:never-lose` runs more of them.
 */
import { expect, test, vi } from 'vitest'

import { describeIfDb } from '@/server/procedures/describeIfDb'

import { isKnown, KEPT, KNOWN_FAULTS } from './knownFaults'
import {
  describeFault,
  fewAtOnce,
  repeat,
  runSeed,
  shorten,
  type Fault,
} from './runSequence'

const MINUTE = 60_000
/** The shortest way to a fault takes many runs to find, and the first few show what is wrong. */
const MOST_REPORTS = 12
/** One seed alone, to repeat a fault. */
const onlySeed = process.env.NEVER_LOSE_SEED
/** How many sequences a long run has. Without it, the few of every pull request run. */
const longRun = process.env.NEVER_LOSE_SEQUENCES
const firstSeed = Number(onlySeed ?? process.env.NEVER_LOSE_FIRST_SEED ?? 1)
const sequences = onlySeed ? 1 : Number(longRun ?? 400)
if (
  !Number.isInteger(firstSeed) ||
  !(Number.isInteger(sequences) && sequences > 0)
)
  throw new Error(
    'The seed and the number of sequences have to be whole numbers',
  )
/** No new sequence begins after this time. A slow computer then does fewer of the same ones. */
const timeLimit = longRun ? 300 * MINUTE : MINUTE

vi.setConfig({ testTimeout: timeLimit + 30 * MINUTE })

describeIfDb('a person with one Mac, two Macs or the website too', () => {
  test('loses no word, whatever they do and in whatever order', async () => {
    // Arrange
    const seeds = Array.from(
      { length: sequences },
      (_, index) => firstSeed + index,
    )
    const end = Date.now() + timeLimit
    const met = new Map<string, number>()
    const found: { seed: number; fault: Fault }[] = []
    let done = 0

    // Act
    await fewAtOnce(seeds, async (seed) => {
      if (Date.now() > end || (found.length && !longRun)) return
      const fault = await runSeed(seed)
      done++
      if (!fault) return
      // Somebody who repeats one seed wants to see its fault, also a known one.
      const known = onlySeed
        ? undefined
        : KNOWN_FAULTS.find((each) => isKnown(fault, each))
      const name = known ? `#${known.issue}` : 'NEW'
      met.set(name, (met.get(name) ?? 0) + 1)
      if (longRun)
        console.warn(
          `seed ${seed}: ${name}, ${fault.violation.message} (${[...fault.signs].join(', ')})`,
        )
      if (!known) found.push({ seed, fault })
    })
    console.warn(
      `${done} of ${sequences} sequences from seed ${firstSeed} on. Faults on the way:`,
      Object.fromEntries(met),
    )

    // Assert
    const reports: string[] = []
    for (const { seed, fault } of found.slice(0, MOST_REPORTS))
      reports.push(describeFault(await shorten(fault), seed))
    expect(reports.join('\n\n'), reports.join('\n\n')).toBe('')
  })

  test.each(KEPT)('loses no word when $what', async ({ acts }) => {
    // Act
    const fault = await repeat(acts)

    // Assert
    expect(fault && describeFault(fault)).toBeNull()
  })

  test.each(KNOWN_FAULTS)('still meets #$issue: $what', async (known) => {
    // Act
    const fault = await repeat(known.acts)

    // Assert
    expect(
      fault && isKnown(fault, known),
      `#${known.issue} does not happen any more. Move it from KNOWN_FAULTS to KEPT in knownFaults.ts, so that it cannot come back unseen.`,
    ).toBe(true)
  })
})
