import { cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { useMarkedSearch } from './useMarkedSearch'

afterEach(() => {
  // The list takes its marks away while the API is still there.
  cleanup()
  vi.unstubAllGlobals()
})

/** A list with one line, as the journal has it. */
function Line({ search }: { search: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useMarkedSearch(ref, search)
  return (
    <div ref={ref}>
      <p data-line-text>prod QA drizzle 10:41:14</p>
    </div>
  )
}

// Value: protects=a found line shows why it was found; fails_when=only words that stand side by side are marked; no_claim=the color of the marks.
test('each searched word is marked, also when they stand apart', () => {
  // Arrange: this test environment has no CSS Custom Highlight API.
  const highlights = new Map<string, Set<Range>>()
  vi.stubGlobal('CSS', { highlights })
  vi.stubGlobal(
    'Highlight',
    class extends Set<Range> {
      constructor(...ranges: Range[]) {
        super(ranges)
      }
    },
  )

  // Act
  render(<Line search="Drizzle prod" />)

  // Assert
  expect([...highlights.get('journal-search')!].map(String)).toEqual([
    'drizzle',
    'prod',
  ])
})
