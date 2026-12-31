import { expect, test } from 'vitest'

import { matchSkills } from './skillCategories'

const WORK = { id: 1, name: 'Work', parentId: null }
const HOME = { id: 2, name: 'Home', parentId: null }
const WORK_MEETINGS = { id: 3, name: 'Meetings', parentId: 1 }
const HOME_MEETINGS = { id: 4, name: 'Meetings', parentId: 2 }

test('a skill that was moved below another parent leaves its first category to the parent', () => {
  // Arrange: "Meetings" started below Work, and somebody moved it below Home.
  const tree = {
    categories: [WORK, HOME, WORK_MEETINGS, HOME_MEETINGS],
    skills: [
      { id: 10, name: 'Work', categoryId: 1 },
      { id: 20, name: 'Home', categoryId: 2 },
      { id: 30, name: 'Meetings', categoryId: 3 },
    ],
    edges: [{ fromNodeId: 20, toNodeId: 30 }],
  }

  // Act
  const { skillByCategory } = matchSkills(tree)

  // Assert
  expect(skillByCategory.get(HOME_MEETINGS.id)).toBe(30)
  expect(skillByCategory.get(WORK_MEETINGS.id)).toBe(10)
})

test('a skill that got the name of another category stands for that one only', () => {
  // Arrange: the skill of Home is called "Work" now, and the one of Work is called "Design".
  const tree = {
    categories: [WORK, HOME],
    skills: [
      { id: 10, name: 'Design', categoryId: 1 },
      { id: 20, name: 'Work', categoryId: 2 },
    ],
    edges: [],
  }

  // Act
  const { skillByCategory } = matchSkills(tree)

  // Assert
  expect([...skillByCategory]).toEqual([[1, 20]])
})

test('a name that fits two categories is remembered for neither, in whatever order they come', () => {
  // Arrange
  const skills = [{ id: 30, name: 'Meetings', categoryId: null }]
  const categories = [WORK, HOME, WORK_MEETINGS, HOME_MEETINGS]

  // Act
  const oneWay = matchSkills({ categories, skills, edges: [] })
  const otherWay = matchSkills({
    categories: categories.toReversed(),
    skills,
    edges: [],
  })

  // Assert
  expect(oneWay.ownCategories.size).toBe(0)
  expect(otherWay.ownCategories.size).toBe(0)
})

test('a skill below its parent belongs to the category there, and not to a main one of the same name', () => {
  // Arrange
  const tree = {
    categories: [
      { id: 1, name: 'Garden', parentId: null },
      HOME,
      { id: 3, name: 'Garden', parentId: 2 },
    ],
    skills: [
      { id: 20, name: 'Home', categoryId: null },
      { id: 30, name: 'Garden', categoryId: null },
    ],
    edges: [{ fromNodeId: 20, toNodeId: 30 }],
  }

  // Act
  const { ownCategories } = matchSkills(tree)

  // Assert
  expect(ownCategories.get(30)).toBe(3)
})
