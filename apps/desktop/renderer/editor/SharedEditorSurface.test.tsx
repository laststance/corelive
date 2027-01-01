// @vitest-environment happy-dom
// The size of the header. Happy DOM has no layout, so these tests read the styles that a control gets from styles.css.
import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { UserSettingsStateSchema } from '@corelive/desktop-contract/settings'
import { Button } from '@corelive/live-editor/ui/button'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SharedCategoryPicker } from './SharedCategoryPicker'
import { SharedEditorSurface } from './SharedEditorSurface'
import { WindowOptions } from './WindowOptions'

const GENERAL = '00000000-0000-4000-8000-0000000000a1'

beforeEach(() => {
  const styles = document.createElement('style')
  styles.textContent = readFileSync(
    join(import.meta.dirname, '../styles.css'),
    'utf8',
  )
  document.head.append(styles)
})
afterEach(() => {
  cleanup()
  document.head.replaceChildren()
  vi.restoreAllMocks()
})

/** Shows LiveEditor with the real controls of its header.
 * @example renderEditor({ liveEditorCompactHeader: true })
 */
function renderEditor(settings: { liveEditorCompactHeader: boolean }): void {
  render(
    <SharedEditorSurface
      windowOptions={
        <WindowOptions
          windowSettings={{
            opacity: 1,
            spacesTrackingEnabled: false,
            isUpdatingSpacesTracking: false,
            handleSpacesTrackingChange: vi.fn(),
            handleOpacityValueChange: vi.fn(),
          }}
          error={null}
          shortcut=""
          onOpenSettings={async () => true}
          onOpenHelp={async () => true}
        />
      }
      textareaProps={{ value: 'Water the plants', onChange: vi.fn() }}
      categoryCount={1}
      categoryPicker={
        <SharedCategoryPicker
          categories={[{ id: GENERAL, name: 'General' }]}
          activeCategoryId={GENERAL}
          onCategoryValueChange={vi.fn()}
        />
      }
      settings={UserSettingsStateSchema.parse(settings)}
      nativeHeader={<Button variant="ghost">Details</Button>}
      isCategoryListPending={false}
      isCategoryListError={false}
      isLiveEditorConfigReady
      activeCategoryId={GENERAL}
      isNoteFieldDisabled={false}
      handleKeepLineClick={vi.fn()}
      closeWindow={vi.fn()}
    />,
  )
}

/** Reads the height that styles.css gives to each control of the header, from left to right.
 * @example readHeights() // => { General: '32px', Details: '32px', … }
 */
function readHeights(): Record<string, string> {
  const header = within(screen.getByRole('banner'))
  return Object.fromEntries(
    [...header.getAllByRole('combobox'), ...header.getAllByRole('button')].map(
      (control) => [
        control.getAttribute('aria-label') ?? control.textContent,
        getComputedStyle(control).height,
      ],
    ),
  )
}

// Value: protects=more room for the note with every control still there; fails_when="Compact Header" does nothing, misses a control, or makes an icon button wider than high; no_claim=the drawn pixels, which were measured in Chromium.
test('with "Compact Header" on, every control of the header is 32px high, 2px from its edges', () => {
  // Arrange / Act
  renderEditor({ liveEditorCompactHeader: true })

  // Assert
  expect(readHeights()).toEqual({
    'Writing category: General': '32px',
    Details: '32px',
    'Options and help': '32px',
    'Close LiveEditor': '32px',
  })
  for (const name of ['Options and help', 'Close LiveEditor'])
    expect(getComputedStyle(screen.getByRole('button', { name })).width).toBe(
      '32px',
    )
  const header = getComputedStyle(screen.getByRole('banner'))
  expect(header.paddingTop).toBe('2px')
  expect(header.paddingBottom).toBe('2px')
})

// Value: protects=the header of everybody who never turned the setting on; fails_when=the small controls come without it; no_claim=the 36px themselves, which come from Button.
test('with "Compact Header" off, no control of the header is small', () => {
  // Arrange / Act
  renderEditor({ liveEditorCompactHeader: false })

  // Assert
  expect(Object.values(readHeights())).not.toContain('32px')
  expect(getComputedStyle(screen.getByRole('banner')).paddingTop).not.toBe(
    '2px',
  )
})

// Value: protects=controls that a finger can hit; fails_when="Compact Header" makes them 32px on a touch screen; no_claim=the 44px themselves, which come from Button.
test('on a touch screen, "Compact Header" leaves the controls their size', () => {
  // Arrange
  vi.spyOn(navigator, 'maxTouchPoints', 'get').mockReturnValue(5)

  // Act
  renderEditor({ liveEditorCompactHeader: true })

  // Assert
  expect(screen.getByRole('button', { name: 'Keep line' })).toBeVisible()
  expect(Object.values(readHeights())).not.toContain('32px')
})

// Value: protects=menus that are as easy to read and to hit as before; fails_when=the rules of the header reach what opens from it; no_claim=the look of the menu.
test('the menu that opens from a compact header keeps its normal size', async () => {
  // Arrange
  renderEditor({ liveEditorCompactHeader: true })

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Options and help' }),
  )

  // Assert
  const settings = within(
    screen.getByRole('dialog', { name: 'Options and help' }),
  ).getByRole('button', { name: /^Settings…/ })
  expect(settings).toBeVisible()
  expect(getComputedStyle(settings).height).not.toBe('32px')
})
