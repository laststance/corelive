/**
 * @fileoverview `--primary` readability (#213, CEO-13 / DES-6; #264).
 *
 * The LiveEditor "Accent" text preset and the headings in notes paint text with
 * `var(--primary)`, so `--primary` must stay AA (4.5:1) on `--background` and
 * `--card` in every theme.
 */
import { THEME_TOKENS } from '@corelive/live-editor/theme-tokens'
import { describe, expect, test } from 'vitest'


import { AA_TEXT_CONTRAST, contrastRatio } from './contrast'

describe('--primary contrast (Accent text preset, headings in notes)', () => {
  // Value: protects=reading headings and accent text on all 14 themes; fails_when=a theme's accent gets under 4.5:1 on the page or a card; no_claim=text on other surfaces.
  test.each(Object.entries(THEME_TOKENS))(
    'keeps --primary at or above 4.5:1 on --background and --card in %s',
    (_theme, tokens) => {
      // Arrange
      const primary = tokens['--primary']

      // Act
      const onBackground = contrastRatio(primary, tokens['--background'])
      const onCard = contrastRatio(primary, tokens['--card'])

      // Assert
      expect(onBackground).toBeGreaterThanOrEqual(AA_TEXT_CONTRAST)
      expect(onCard).toBeGreaterThanOrEqual(AA_TEXT_CONTRAST)
    },
  )
})
