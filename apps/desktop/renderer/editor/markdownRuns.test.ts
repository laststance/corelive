/**
 * @fileoverview Which parts of a note look like Markdown.
 *
 * Value: protects=marks the writer closed get their look and everything else stays plain; fails_when=a style
 * covers other text than its own, or half-typed marks flicker; no_claim=how the styles are drawn.
 */
import { expect, test } from 'vitest'

import { markdownRuns } from './markdownRuns'

/** The styled parts of a note, as [look, text]. */
const styled = (text: string) =>
  markdownRuns(text)
    .filter((run) => run.kind !== null)
    .map((run) => [run.kind, run.text])

test.each([
  ['a heading', '# Plan', [['heading', '# Plan']]],
  ['a small heading', '###### Plan **b**', [['heading', '###### Plan **b**']]],
  ['bold text', 'a **b c** d', [['bold', '**b c**']]],
  ['bold text with underscores', '__b__', [['bold', '__b__']]],
  ['inline code', 'run `pnpm dev` now', [['code', '`pnpm dev`']]],
  ['code with a backtick inside', '``a`b``', [['code', '``a`b``']]],
  [
    'a link',
    'see [docs](https://a.dev/x)',
    [['link', '[docs](https://a.dev/x)']],
  ],
  [
    'a bare address',
    'https://a.dev/x?y=1 ok',
    [['link', 'https://a.dev/x?y=1']],
  ],
  [
    'an address inside a Japanese sentence',
    '資料はhttps://a.dev/xを見てください。（https://a.dev/y）も',
    [
      ['link', 'https://a.dev/x'],
      ['link', 'https://a.dev/y'],
    ],
  ],
  [
    'Japanese text',
    '**締め切り**は`金曜`',
    [
      ['bold', '**締め切り**'],
      ['code', '`金曜`'],
    ],
  ],
  [
    'marks inside code',
    '`**a**` **b**',
    [
      ['code', '`**a**`'],
      ['bold', '**b**'],
    ],
  ],
])('%s gets its look', (_label, text, expected) => {
  // Act
  const parts = styled(text)

  // Assert
  expect(parts).toEqual(expected)
})

test('a code block keeps its look over lines until its own fence closes it', () => {
  // Arrange
  const note = [
    'Before',
    '```ts',
    '# not a heading',
    '~~~',
    '````',
    'After',
  ].join('\n')

  // Act
  const runs = markdownRuns(note)

  // Assert
  expect(runs).toEqual([
    { text: 'Before\n', kind: null },
    { text: '```ts\n# not a heading\n~~~\n````', kind: 'code' },
    { text: '\nAfter', kind: null },
  ])
})

test('backticks that close on their own line are inline code, so the next line keeps its look', () => {
  // Act
  const parts = styled('```foo```\n# Plan')

  // Assert
  expect(parts).toEqual([
    ['code', '```foo```'],
    ['heading', '# Plan'],
  ])
})

test('a fence of tildes may have backticks behind it', () => {
  // Act
  const parts = styled('~~~ `a`\nb\n~~~\n# Plan')

  // Assert
  expect(parts).toEqual([
    ['code', '~~~ `a`\nb\n~~~'],
    ['heading', '# Plan'],
  ])
})

test('letters that touch the last styled part are kept, because they decide where it wraps', () => {
  // Act
  const runs = markdownRuns('aaaaaa **b**xyz')

  // Assert
  expect(runs).toEqual([
    { text: 'aaaaaa ', kind: null },
    { text: '**b**', kind: 'bold' },
    { text: 'xyz', kind: null },
  ])
})

test('a code block without an end reaches the end of the note', () => {
  // Act
  const parts = styled('```\na\n')

  // Assert
  expect(parts).toEqual([['code', '```\na\n']])
})

test.each([
  '**a',
  '`a',
  '[a](',
  '****',
  '** a **',
  '#tag',
  '#',
  'a__b__c',
  '2 * 3 * 4',
  '- [ ] Buy milk',
  '``',
  '',
])('%j stays plain text', (text) => {
  // Act
  const runs = markdownRuns(text)

  // Assert
  expect(runs).toEqual([])
})

test('the runs always repeat the whole note, so each look lies on its own text', () => {
  // Arrange — every order of three lines from a set that has all kinds of marks.
  const lines = [
    '# A',
    'b **c** d',
    '```',
    '`e` f',
    '',
    'g [h](i) https://j.k',
    '**l',
  ]
  const notes = lines.flatMap((first) =>
    lines.flatMap((second) =>
      lines.map((third) => [first, second, third].join('\n')),
    ),
  )

  // Act
  const drawn = notes.map((note) =>
    markdownRuns(note)
      .map((run) => run.text)
      .join(''),
  )

  // Assert
  expect(notes).toHaveLength(343)
  expect(drawn.filter((text, index) => text !== notes[index])).toEqual(
    // Notes without any mark that is complete draw nothing.
    Array.from({ length: 8 }, () => ''),
  )
})

test('a very long line keeps its heading look, and its other marks are not searched', () => {
  // Arrange — 2,000 characters are still searched.
  const letters = 'x'.repeat(1995)

  // Act
  const longest = styled(`${letters}**b**`)
  const tooLong = styled(`x${letters}**b**`)
  const heading = markdownRuns(`# ${letters}**b**`)

  // Assert
  expect(longest).toEqual([['bold', '**b**']])
  expect(tooLong).toEqual([])
  expect(heading).toHaveLength(1)
  expect(heading[0]).toMatchObject({ kind: 'heading' })
  expect(heading[0]?.text).toHaveLength(2002)
})

test.each([
  '[Mercury](https://en.wikipedia.org/wiki/Mercury_(planet))',
  '[docs](https://a.dev/x "The title")',
  "[docs](https://a.dev/x_(y)_z 'The title')",
])(
  '%s is one link, with the parentheses and the title of its address',
  (link) => {
    // Act
    const runs = styled(`see ${link} (soon)`)

    // Assert
    expect(runs).toEqual([['link', link]])
  },
)

test('many open links on one line are read without a long wait', () => {
  // Arrange
  const line = '[a]((((((('.repeat(200)
  const start = performance.now()

  // Act
  const runs = markdownRuns(line)

  // Assert
  expect(runs).toEqual([])
  expect(performance.now() - start).toBeLessThan(200)
})
