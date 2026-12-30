import { describe, test, expect } from 'vitest'

import {
  HEATMAP_CATHEDRAL_MIN,
  HEATMAP_FULL_DAY_MIN,
  HEATMAP_GOOD_DAY_MIN,
  HEATMAP_LEVEL_TOKENS,
  getHeatmapIntensityFromCount,
} from './heatmap-intensity'

describe('getHeatmapIntensityFromCount', () => {
  test('shows the coolest level on a rest day with nothing completed', () => {
    // Arrange
    const dayCount = 0

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(0)
  })

  test('warms to the started band on the very first completion', () => {
    // Arrange
    const dayCount = 1

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(1)
  })

  test('crosses into the good-day band at two completions', () => {
    // Arrange — the count is raw: two completions whether distinct tasks or the
    // same task repeated (DESIGN.md: repeats are XP, never deduplicated)
    const dayCount = 2

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(2)
  })

  test('holds the good-day band through three completions', () => {
    // Arrange
    const dayCount = 3

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(2)
  })

  test('crosses into the full-day band at four completions', () => {
    // Arrange
    const dayCount = 4

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(3)
  })

  test('holds the full-day band through six completions', () => {
    // Arrange
    const dayCount = 6

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(3)
  })

  test('reaches cathedral-lit at seven completions', () => {
    // Arrange
    const dayCount = 7

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(4)
  })

  test('stays cathedral-lit for an unusually huge count', () => {
    // Arrange
    const dayCount = 100

    // Act
    const intensity = getHeatmapIntensityFromCount(dayCount)

    // Assert
    expect(intensity).toBe(4)
  })
})

describe('HEATMAP_LEVEL_TOKENS', () => {
  test('lists the five --hm CSS tokens in cool-to-warm order so band index maps to token', () => {
    // Arrange / Act / Assert
    expect(HEATMAP_LEVEL_TOKENS).toEqual([
      'var(--hm-0)',
      'var(--hm-1)',
      'var(--hm-2)',
      'var(--hm-3)',
      'var(--hm-4)',
    ])
  })
})

describe('heatmap band thresholds', () => {
  test('locks the band boundaries so heatmap cells and the dialog never drift', () => {
    // Arrange / Act / Assert — these feed both the dialog bands and
    // ContributionGraph's panelColors; changing one without the other would
    // desync a cell's color from its dialog level
    expect(HEATMAP_GOOD_DAY_MIN).toBe(2)
    expect(HEATMAP_FULL_DAY_MIN).toBe(4)
    expect(HEATMAP_CATHEDRAL_MIN).toBe(7)
  })
})
