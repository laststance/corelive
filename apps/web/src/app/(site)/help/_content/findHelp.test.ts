import { expect, test } from 'vitest'

import { findHelp } from './findHelp'
import { listSearchEntries, type SearchEntry } from './searchHelp'

const entry = (
  title: string,
  group: string,
  rest: Partial<SearchEntry> = {},
): SearchEntry => ({
  href: `/help/${title}`,
  title,
  detail: '',
  group,
  ...rest,
})

const titlesFor = (query: string): string[] =>
  findHelp(listSearchEntries(), query).flatMap(({ entries }) =>
    entries.map(({ title }) => title),
  )

// Value: protects=people who use their own words; fails_when=a common word for a setting, a menu item or a tool
// finds nothing or something else first; no_claim=words that nobody here thought of.
test.each([
  ['always on top', 'Keep on top'],
  ['recurring', 'How do I get the same lines every day?'],
  ['backup', 'How do I make a copy of my writing?'],
  ['hotkey', 'How do I open CoreLive from any app?'],
  ['dock', 'How do I hide the CoreLive icon?'],
  ['daily lines', 'Daily lines'],
  ['⌘O', 'Open File…'],
  ['set_editor_opacity', 'Change how solid the window is'],
  ['mcp', 'How do I connect an AI agent?'],
  ["can't chrome", 'Why can’t Chrome add the page?'],
])('a person who types "%s" sees "%s" first', (query, title) => {
  // Act
  const titles = titlesFor(query)

  // Assert
  expect(titles[0]).toBe(title)
})

test('every typed word has to fit, so more words give fewer results', () => {
  // Act
  const one = titlesFor('window')
  const two = titlesFor('window gone')

  // Assert
  expect(two).toContain('Where did my window go?')
  expect(two.length).toBeLessThan(one.length)
})

test('a word inside another word is no result', () => {
  // Arrange
  const entries = [
    entry('The window is gone', 'Questions'),
    entry('Keep on top', 'Settings'),
  ]

  // Act
  const found = findHelp(entries, 'on')

  // Assert
  expect(found).toEqual([{ group: 'Settings', entries: [entries[1]] }])
})

test('a question stands above a setting with the same words, and a tool stands below', () => {
  // Arrange
  const entries = [
    entry('Sound', 'Tools for AI agents'),
    entry('Sound', 'Settings'),
    entry('Sound', 'Questions'),
  ]

  // Act
  const found = findHelp(entries, 'sound')

  // Assert
  expect(found.map(({ group }) => group)).toEqual([
    'Questions',
    'Settings',
    'Tools for AI agents',
  ])
})

test('an empty search and a word that is nowhere give no results', () => {
  // Arrange
  const entries = listSearchEntries()

  // Act / Assert
  expect(findHelp(entries, '  ')).toEqual([])
  expect(findHelp(entries, 'kanban')).toEqual([])
})
