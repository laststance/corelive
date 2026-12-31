/** Columns and rows of the Skill Tree canvas; every skill has a place of its own. */
const COLUMNS = 7
const ROWS = 6

/** The most skills one tree can have. */
export const SKILL_LIMIT = COLUMNS * ROWS

/** A skill's center on the canvas, 0 to 1 in both directions. */
interface Place {
  x: number
  y: number
}

/** Turns a cell of the canvas into its center.
 * @example toPlace(0, 0) // => { x: 0.071…, y: 0.083… }
 */
function toPlace(column: number, row: number): Place {
  return { x: (column + 0.5) / COLUMNS, y: (row + 0.5) / ROWS }
}

/**
 * Gives every skill of a new tree a place, one group below the other.
 *
 * {@link startSkillNodes} calls it. A group is a category with its children; standing in one column,
 * they are joined by one vertical line.
 * @param groupSizes - How many skills each group has, in the order to place them.
 * @returns One place per skill, group after group; at most {@link SKILL_LIMIT}.
 * @example placeGroups([2, 1]) // => the two first cells of column 1, then the first of column 2
 */
export function placeGroups(groupSizes: number[]): Place[] {
  const filled = Array.from({ length: COLUMNS }, () => 0)
  const places: Place[] = []

  for (const size of groupSizes) {
    let column = findShortestColumn(filled)
    for (let member = 0; member < size; member++) {
      // A long group goes on in another column when its own is full.
      if (filled[column] === ROWS) column = findShortestColumn(filled)
      const row = filled[column]!
      if (row === ROWS) return places
      places.push(toPlace(column, row))
      filled[column] = row + 1
    }
  }
  return places
}

/** Finds the column with the fewest skills, the leftmost of them on a tie.
 * @example findShortestColumn([2, 1, 1]) // => 1
 */
function findShortestColumn(filled: number[]): number {
  return filled.indexOf(Math.min(...filled))
}

/**
 * Finds a place for one more skill without moving the others, row by row from the left.
 * @param taken - The places of the skills that are there.
 * @returns The first free place, or null when the canvas is full.
 * @example findFreePlace([]) // => the first cell
 */
export function findFreePlace(taken: Place[]): Place | null {
  const takenCells = new Set(
    taken.map(
      ({ x, y }) =>
        Math.min(ROWS - 1, Math.floor(y * ROWS)) * COLUMNS +
        Math.min(COLUMNS - 1, Math.floor(x * COLUMNS)),
    ),
  )
  for (let cell = 0; cell < SKILL_LIMIT; cell++)
    if (!takenCells.has(cell))
      return toPlace(cell % COLUMNS, Math.floor(cell / COLUMNS))
  return null
}
