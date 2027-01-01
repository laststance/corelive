import { expect, test } from 'vitest'

import { RELEASE_STAGE_NOTE, withStage } from './release-stage'

test('a person reads the stage behind a version and behind the name', () => {
  // Act / Assert
  expect(withStage('0.37.0')).toBe('0.37.0 Alpha')
  expect(withStage('CoreLive')).toBe('CoreLive Alpha')
})

test('the note says what an alpha means for whoever relies on CoreLive', () => {
  // Act / Assert
  expect(RELEASE_STAGE_NOTE).toBe(
    'CoreLive is in alpha: it changes often, and a new version can work differently. Your notes stay in a file on your Mac.',
  )
})
