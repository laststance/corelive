import { expect, test } from 'vitest'

import { contrastRatio, isSameToTheEye, parseHex } from './textContrast'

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

// Value: protects=a list of colors without a choice that changes nothing; fails_when=two near blacks count as two colors, or an accent that differs is left out; no_claim=how the theme writes its colors.
test('two near blacks look the same, and a colored accent does not', () => {
  // Act / Assert
  expect(isSameToTheEye([10, 10, 10], [23, 23, 23])).toBe(true)
  expect(isSameToTheEye([20, 30, 40], [20, 90, 160])).toBe(false)
})
