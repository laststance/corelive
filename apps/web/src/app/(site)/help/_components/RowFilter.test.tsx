import { cleanup, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'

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

// Value: protects=the rest of a word that somebody still types, and the way to a row; fails_when=the row of the address
// takes the focus out of the field once the scripts are there, or a word that the browser gives back after a reload keeps
// the row from getting it; no_claim=which browsers give words back.
test.each([
  { who: 'somebody who still types', isInField: true, focused: 'searchbox' },
  { who: 'a page after a reload', isInField: false, focused: 'paragraph' },
])(
  'on an address with a word and a row, $who has the focus on the $focused',
  async ({ isInField, focused }) => {
    // Arrange: the page of the server with a word in the field
    window.history.replaceState(null, '', '/?filter=do#dock')
    onTestFinished(() => window.history.replaceState(null, '', '/'))
    // The test page has no layout.
    Element.prototype.scrollIntoView = vi.fn()
    const page = (
      <RowFilter label="Filter 2 settings" parts={[]}>
        <section>
          <h2 id="all">All</h2>
          <p data-row="" id="dock" tabIndex={-1}>
            Show in the Dock
          </p>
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
    const field = container.querySelector('input')!
    field.value = 'do'
    if (isInField) field.focus()

    // Act: the scripts arrive
    render(page, { container, hydrate: true })

    // Assert
    expect(document.activeElement).toBe(
      focused === 'searchbox' ? field : screen.getByText('Show in the Dock'),
    )
    expect(field).toHaveValue('do')
    expect(screen.getByText('Play a sound')).not.toBeVisible()
  },
)
