/** Numbers that look random and are the same again for the same seed (mulberry32). */
export interface Random {
  /** At least 0, and less than 1. */
  next: () => number
  pick: <Item>(items: readonly Item[]) => Item
  /** Whether something happens that does so in this share of all cases. */
  chance: (share: number) => boolean
}

/** @example createRandom(7).pick(['Tea', 'Rent']) // the same word at every start */
export function createRandom(seed: number): Random {
  let state = seed
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    pick: (items) => items[Math.floor(next() * items.length)]!,
    chance: (share) => next() < share,
  }
}
