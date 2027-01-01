import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'
import { JOURNAL_SEARCH_ELEMENT_ID } from '@/lib/showJournal'
import { setSingleKeysOn } from '@/lib/singleKeys'

import { JournalSearchButton } from '../home/_components/JournalSearchButton'

import { PageHeader } from './PageHeader'
import { openHelp } from './PageHelp'

beforeEach(() => {
  render(
    <SidebarProvider>
      <PageHeader title="Dashboard" actions={<JournalSearchButton />} />
      <input
        id={JOURNAL_SEARCH_ELEMENT_ID}
        aria-label="Search finished lines"
      />
      <input aria-label="Another field" />
    </SidebarProvider>,
  )
})
afterEach(() => {
  act(() => setSingleKeysOn(true))
  cleanup()
  window.localStorage.clear()
})

// Value: protects=one key reaches the search from the top of the page; fails_when=the key does nothing or writes a slash into the field; no_claim=the search itself.
test('the slash key and the Search button put the caret into the journal search', async () => {
  // Arrange
  const field = screen.getByRole('textbox', { name: 'Search finished lines' })

  // Act
  await userEvent.keyboard('/')

  // Assert
  expect(field).toHaveFocus()
  expect(field).toHaveValue('')

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))

  // Assert
  expect(field).toHaveFocus()
})

test('the question mark opens Help, and Escape closes it again', async () => {
  // Act
  await userEvent.keyboard('?')

  // Assert
  expect(screen.getByRole('dialog', { name: 'Help' })).toBeVisible()
  expect(
    screen.getByRole('heading', { name: 'How do finished lines get here?' }),
  ).toBeVisible()

  // Act
  await userEvent.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('dialog')).toBeNull()
})

// Value: protects=text stays text; fails_when=a slash or a question mark in a field moves the caret or opens Help; no_claim=Japanese input, which QA covers.
test('the same keys are ordinary letters inside a field', async () => {
  // Arrange
  const field = screen.getByRole('textbox', { name: 'Another field' })
  await userEvent.click(field)

  // Act
  await userEvent.keyboard('and/or?')

  // Assert
  expect(field).toHaveValue('and/or?')
  expect(field).toHaveFocus()
  expect(screen.queryByRole('dialog')).toBeNull()
})

// Value: protects=dictated text presses no key (WCAG 2.1.4); fails_when=a key still acts after the switch is off, or the choice is lost on reload; no_claim=dictation software.
test('nothing happens on these keys after a person turned them off', async () => {
  // Arrange
  act(() => setSingleKeysOn(false))

  // Act
  await userEvent.keyboard('/')
  await userEvent.keyboard('?')

  // Assert
  expect(
    screen.getByRole('textbox', { name: 'Search finished lines' }),
  ).not.toHaveFocus()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(window.localStorage.getItem('corelive-single-keys')).toBe('off')
})

// Value: protects=the keyboard keeps its place after Help; fails_when=the focus falls to the page and the next Tab starts at the top; no_claim=none beyond protects.
test('closing Help gives the focus back to the control that opened it', async () => {
  // Arrange
  const help = screen.getByRole('button', { name: 'Help' })
  await userEvent.click(help)
  expect(screen.getByRole('dialog', { name: 'Help' })).toBeVisible()

  // Act
  await userEvent.keyboard('{Escape}')

  // Assert
  await waitFor(() => expect(help).toHaveFocus())
})

test('"Show all keys" opens Help at the list of keys', async () => {
  // Act
  act(() => openHelp('keys'))

  // Assert
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Keys' })).toHaveFocus(),
  )
})

test.each([
  ['days', 'More about the Dashboard', '/help/dashboard'],
  ['exp', 'More about EXP+', '/help/exp'],
  ['settings', 'More about your account', '/help/account'],
] as const)(
  'Help on the page about %s leads to its article and to the search of all help',
  async (about, name, href) => {
    // Arrange
    cleanup()
    render(
      <SidebarProvider>
        <PageHeader title="A page" helpAbout={about} />
      </SidebarProvider>,
    )

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Help' }))

    // Assert
    expect(
      screen.getByRole('link', { name: `${name} (opens in a new tab)` }),
    ).toHaveAttribute('href', href)
    expect(
      screen.getByRole('link', {
        name: 'Search all help (opens in a new tab)',
      }),
    ).toHaveAttribute('href', '/help')
  },
)

test('Settings names the keys of the heatmap, and EXP+ leaves them out', async () => {
  // Arrange
  cleanup()
  const { rerender } = render(
    <SidebarProvider>
      <PageHeader title="Settings" helpAbout="settings" />
    </SidebarProvider>,
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Help' }))

  // Assert
  expect(screen.getByText('Move between days on the heatmap')).toBeVisible()
  expect(screen.getByText('Show or hide the sidebar')).toBeVisible()

  // Act
  rerender(
    <SidebarProvider>
      <PageHeader title="EXP+" helpAbout="exp" />
    </SidebarProvider>,
  )

  // Assert
  expect(
    screen.queryByText('Move between days on the heatmap'),
  ).not.toBeInTheDocument()
  expect(screen.getByText('Show or hide the sidebar')).toBeVisible()
})
