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
  expect(styled(text)).toEqual(expected)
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
  ])
})

test('a code block without an end reaches the end of the note', () => {
  expect(styled('```\na\n')).toEqual([['code', '```\na\n']])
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
  expect(markdownRuns(text)).toEqual([])
})

test('the runs always repeat the note from its start, so each look lies on its own text', () => {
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
  const wrong = notes.filter(
    (note) =>
      !note.startsWith(
        markdownRuns(note)
          .map((run) => run.text)
          .join(''),
      ),
  )

  // Assert
  expect(notes).toHaveLength(343)
  expect(wrong).toEqual([])
})

test('a very long line keeps its heading look, and its other marks are not searched', () => {
  // Arrange
  const long = 'x '.repeat(1100)

  // Act / Assert
  expect(styled(`${long}**b**`)).toEqual([])
  expect(styled(`# ${long}`)).toEqual([['heading', `# ${long}`]])
})
