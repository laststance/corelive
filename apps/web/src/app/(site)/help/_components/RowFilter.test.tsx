import { cleanup, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, onTestFinished, test } from 'vitest'

import { RowFilter } from './RowFilter'

afterEach(cleanup)

// Value: protects=words that somebody types on a slow connection; fails_when=the word of the address takes their place
// once the scripts are there; no_claim=what each browser keeps of a field meanwhile.
test.each([
  {
    typed: 'sound',
    shown: 'sound',
    row: 'Play a sound',
    hidden: 'Show in the Dock',
  },
  {
    typed: '',
    shown: 'dock',
    row: 'Show in the Dock',
    hidden: 'Play a sound',
  },
])(
  'on an address with the filter "dock", a field with "$typed" before the scripts are there shows "$shown"',
  ({ typed, shown, row, hidden }) => {
    // Arrange: the page of the server
    window.history.replaceState(null, '', '/?filter=dock')
    onTestFinished(() => window.history.replaceState(null, '', '/'))
    const page = (
      <RowFilter label="Filter 2 settings" parts={[]}>
        <section>
          <h2 id="all">All</h2>
          <p data-row="">Show in the Dock</p>
          <p data-row="">Play a sound</p>
        </section>
      </RowFilter>
    )
    const container = document.createElement('div')
    document.body.append(container)
    container.append(
      ...new DOMParser().parseFromString(renderToString(page), 'text/html').body
        .childNodes,
    )
    container.querySelector('input')!.value = typed

    // Act: the scripts arrive
    render(page, { container, hydrate: true })

    // Assert
    expect(
      screen.getByRole('searchbox', { name: 'Filter 2 settings' }),
    ).toHaveValue(shown)
    expect(screen.getByText(row)).toBeVisible()
    expect(screen.getByText(hidden)).not.toBeVisible()
  },
)
