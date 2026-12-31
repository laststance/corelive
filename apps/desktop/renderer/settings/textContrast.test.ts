import { expect, test } from 'vitest'

import { contrastRatio, parseHex } from './textContrast'

// Value: protects=the warning about a color that is hard to read; fails_when=the numbers differ from those of WCAG; no_claim=the color of the page, which only a browser knows.
test.each([
  ['#000000', '#ffffff', 21],
  ['#ffffff', '#ffffff', 1],
  ['#767676', '#ffffff', 4.54],
  ['#101010', '#0a0a0a', 1.04],
])('the contrast of %s on %s is %d', (text, page, ratio) => {
  // Arrange
  const [one, other] = [parseHex(text), parseHex(page)]
  if (!one || !other) throw new Error('Both are colors')

  // Act / Assert
  expect(contrastRatio(one, other)).toBeCloseTo(ratio, 1)
})

test("a color of a theme is not a color of one's own", () => {
  // Act / Assert
  expect(parseHex('var(--foreground)')).toBeNull()
})
