import { expect, test } from 'vitest'

import { addressFor, findHelp, reasonFor } from './findHelp'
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
  findHelp(listSearchEntries(), query).groups.flatMap(({ entries }) =>
    entries.map(({ title }) => title),
  )

// Value: protects=people who use their own words; fails_when=a common word for a setting, a menu item or a tool
// finds nothing or something else first; no_claim=words that nobody here thought of.
test.each([
  ['always on top', 'How do I keep the window where I need it?'],
  ['recurring', 'How do I get the same lines every day?'],
  ['backup', 'How do I make a copy of all my writing?'],
  ['back up', 'How do I make a copy of all my writing?'],
  ['hotkey', 'How do I open CoreLive from any app?'],
  ['dock', 'How do I hide the CoreLive icon?'],
  ['daily lines', 'How do I get the same lines every day?'],
  ['settings', 'Settings'],
  ['undo', 'How do I bring a finished line back?'],
  ['⌘O', 'Open File…'],
  ['cmd z', 'Undo'],
  ['command enter', 'Why does ⌘ return only make a new line?'],
  ['⌘k', '⌘K: Opens the search.'],
  ['cmd shift s', 'Save to File As…'],
  ['⌘⇧S', 'Save to File As…'],
  ['⌘+⇧+S', 'Save to File As…'],
  ['⌘+', 'Zoom In'],
  ['cmd +', 'Zoom In'],
  ['cmd -', 'Zoom Out'],
  ['cmd+z', 'Undo'],
  ['←', '← or →: Goes to the week before or after.'],
  ['set_editor_opacity', 'Change how solid the window is'],
  ['mcp', 'How do I connect an AI agent?'],
  ["can't chrome", 'Why can’t Chrome add the page?'],
  ['Open a web page first.', 'Why can’t Chrome add the page?'],
  ['how do I delete a category', 'How do I sort lines into categories?'],
  ['how to delete a line', 'Can finished lines leave my note?'],
  ['where are my notes', 'Where is my writing?'],
  ['is my data private', 'Where is my writing?'],
  ['lost my text', 'Where did my line go?'],
  ['restore deleted text', 'Where did my line go?'],
  ['recover deleted note', 'Where did my line go?'],
  ['fonts', 'How do I change the colors and the text?'],
  ['catagory', 'How do I sort lines into categories?'],
  ['launch at startup', 'How do I hide the CoreLive icon?'],
  ['uninstall', 'How do I remove CoreLive?'],
  ['how do i start', 'How do I write my first line?'],
  ['how to install', 'How do I install CoreLive?'],
  ['not opening', 'What if CoreLive does not open?'],
  ['enter', 'How do I finish a line?'],
  ['how do i get my text back', 'Where did my line go?'],
  ['skill', 'What is Skill Tree?'],
  ['frozen', 'What if CoreLive does not open?'],
  ['quit app', 'Quit'],
  ['share a picture', 'What does CoreLive Dashboard show?'],
  ['price', 'Does CoreLive cost anything?'],
  ['windows', 'What do I need to run CoreLive?'],
  ['iphone', 'What do I need to run CoreLive?'],
  ['delete account', 'How do I delete my account?'],
  ['support', 'How do I report a problem?'],
  ['language', 'What do I need to run CoreLive?'],
  ['reminder', 'Does CoreLive have due dates, reminders or teams?'],
  ['due date', 'Does CoreLive have due dates, reminders or teams?'],
  ['password', 'How do I sign in, or get back in?'],
  ['how to add subcategory', 'How do I sort lines into categories?'],
  ['- [x]', 'How do I finish a line?'],
  ['[x]', 'How do I finish a line?'],
  ['edit finished line', 'Can I change a finished line or its time?'],
  ['change time of finished line', 'Can I change a finished line or its time?'],
  ['add line for yesterday', 'Can I change a finished line or its time?'],
  ['line disappeared', 'Where did my line go?'],
  ['sign in', 'How do I sign in, or get back in?'],
  ['log in', 'Do I need an account?'],
  ['cannot sign in', 'How do I sign in, or get back in?'],
  ['sign out', 'What happens when I sign out?'],
  ['remove account', 'How do I delete my account?'],
  ['search my notes', 'How do I find an old line?'],
  ['security', 'Where is my writing?'],
  ['midnight', 'How do I get the same lines every day?'],
  ['usb', 'How do I move CoreLive to a new Mac?'],
  ['airdrop', 'How do I move CoreLive to a new Mac?'],
  ['pdf', 'How do I open and save text files?'],
  ['m1', 'What do I need to run CoreLive?'],
  ['input monitoring', 'Why does my shortcut do nothing?'],
  ['strikethrough', 'How do I bring a finished line back?'],
  ['without an account', 'Do I need an account?'],
  ['category form', 'How do I sort lines into categories?'],
  ['restore backup', 'How do I bring my writing back from a copy?'],
  ['time machine', 'How do I open my notes of an earlier day?'],
  ['crash', 'What if CoreLive does not open?'],
  ["Couldn't open LiveEditor", 'What if CoreLive does not open?'],
  [
    '“CoreLive” is damaged and can’t be opened. You should move it to the Trash.',
    'What if CoreLive does not open?',
  ],
  ['which version do i have', 'How do I get the newest version?'],
])('a person who types "%s" sees "%s" first', (query, title) => {
  // Act
  const titles = titlesFor(query)

  // Assert
  expect(titles[0]).toBe(title)
})

test('"does not start" also finds the article about an app that does not open', () => {
  // Act / Assert: the first one is about beginning, because "not" is too common to look for
  expect(titlesFor('does not start').slice(0, 3)).toContain(
    'What if CoreLive does not open?',
  )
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
  expect(
    found.groups.map(({ group, entries: rows }) => [
      group,
      rows.map(({ title }) => title),
    ]),
  ).toEqual([['Settings', ['Keep on top']]])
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
  expect(found.groups.map(({ group }) => group)).toEqual([
    'Questions',
    'Settings',
    'Tools for AI agents',
  ])
})

test('an empty search and a word that is nowhere give no results', () => {
  // Arrange
  const entries = listSearchEntries()

  // Act / Assert
  expect(findHelp(entries, '  ').groups).toEqual([])
  expect(findHelp(entries, 'kanban').groups).toEqual([])
})

test('when no entry has every word, the closest ones come back and say so', () => {
  // Arrange
  const entries = [
    entry('Export writing', 'Settings'),
    entry('Preview', 'Settings'),
  ]

  // Act
  const found = findHelp(entries, 'export calendar')

  // Assert
  expect(found).toEqual({
    groups: [{ group: 'Settings', entries: [entries[0]] }],
    isClose: true,
    total: 1,
    words: ['export', 'calendar'],
  })
})

test('a word that only looks alike is said to be close, and never stands above the word itself', () => {
  // Arrange
  const entries = [
    entry('Point at a day', 'Settings'),
    entry('Print a note', 'Questions'),
  ]

  // Act
  const exact = findHelp(entries, 'print')
  const guess = findHelp(entries.slice(0, 1), 'print')

  // Assert
  expect(
    exact.groups.map(({ group, entries: found }) => [
      group,
      ...found.map(({ title }) => title),
    ]),
  ).toEqual([['Questions', 'Print a note']])
  expect(exact.isClose).toBe(false)
  expect(guess.isClose).toBe(true)
})

test('the beginning of a word in a text finds an entry, also when another one has it in its title', () => {
  // Arrange
  const entries = [
    entry('Open File…', 'Menus'),
    entry('Settings...', 'Menus', { detail: 'Opens Settings.' }),
  ]

  // Act
  const found = findHelp(entries, 'open')

  // Assert
  expect(
    found.groups.map(({ group, entries: members }) => [
      group,
      ...members.map(({ title }) => title),
    ]),
  ).toEqual([['Menus', 'Open File…', 'Settings...']])
})

test('a result says why it is there, with the sentence that has the word', () => {
  // Arrange
  const result = entry('How do I get the same lines every day?', 'Questions', {
    detail: 'Write them into Settings.',
    more: 'Press Save.\nThe lines come at midnight. When CoreLive is closed, they come later.',
  })

  // Act / Assert
  expect(reasonFor(result, ['midnight'])).toBe('The lines come at midnight.')
  expect(reasonFor(result, ['lines'])).toBe('Write them into Settings.')
})

// Value: protects=a person who searches for something that is one part of a page; fails_when=the result opens the page at its
// top, or a word of the title already leads into a part; no_claim=where the browser scrolls to.
test.each([
  ['delete category', 'categories', '#delete-a-category'],
  ['airdrop', 'new-mac', '#on-the-old-mac'],
  [
    'you found a security problem',
    'report-a-problem',
    '#you-found-a-security-problem',
  ],
  ['undo', 'undo', ''],
  // One of its parts is about restoring, but not about a backup.
  ['restore backup', 'bring-writing-back', ''],
  // The steps for the app stand above the part that deletes all writing, and so does the warning.
  ['Finder Trash', 'remove', ''],
  // "Connected" and "Not connected" both have the word.
  ['agent not connected', 'agent-does-not-connect', ''],
])('%s leads to the right place of %s', (query, slug, part) => {
  // Arrange
  const entries = listSearchEntries()
  const { groups, words } = findHelp(entries, query)

  // Act
  const entry = groups
    .flatMap((group) => group.entries)
    .find(({ href }) => href === `/help/${slug}`)!

  // Assert
  expect(addressFor(entry, words)).toBe(`/help/${slug}${part}`)
})
