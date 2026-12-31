import { expect, test } from 'vitest'

import { groupSkills } from './groupSkills'

const SKILLS = [1, 2, 3, 4].map((id) => ({ id }))

/** Writes groups as ids, so an expected tree fits into one line.
 * @example toIds([{ skill: { id: 1 }, children: [] }]) // => [[1, []]] */
function toIds(groups: ReturnType<typeof groupSkills>): unknown[] {
  return groups.map(({ skill, children }) => [skill.id, toIds(children)])
}

// Value: protects=every skill is on the page exactly once; fails_when=a skill below another one is missing or stands at the top too; no_claim=the drawing.
test('skills below another one stand in its group, in the order of the list', () => {
  // Arrange
  const edges = [
    { fromNodeId: 1, toNodeId: 4 },
    { fromNodeId: 1, toNodeId: 2 },
  ]

  // Act
  const groups = groupSkills(SKILLS, edges)

  // Assert
  expect(toIds(groups)).toEqual([
    [
      1,
      [
        [2, []],
        [4, []],
      ],
    ],
    [3, []],
  ])
})

test('lines that lead in a circle lose no skill', () => {
  // Arrange
  const edges = [
    { fromNodeId: 1, toNodeId: 2 },
    { fromNodeId: 2, toNodeId: 1 },
  ]

  // Act
  const groups = groupSkills(SKILLS, edges)

  // Assert
  expect(toIds(groups)).toEqual([
    [3, []],
    [4, []],
    [1, [[2, []]]],
  ])
})
