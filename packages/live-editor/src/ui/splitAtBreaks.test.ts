import { expect, test } from 'vitest'

import { splitAtBreaks } from './splitAtBreaks'

test.each([
  [
    'ditto /tmp/CoreLive.app /Applications/CoreLive.app',
    ['ditto ', '/tmp/', 'CoreLive.app ', '/Applications/', 'CoreLive.app'],
  ],
  ['curl https://corelive.app/', ['curl ', 'https://', 'corelive.app/']],
  ['~/Library/Fonts', ['~/Library/', 'Fonts']],
  ['add "/Applications/X"', ['add ', '"/Applications/', 'X"']],
])('"%s" goes on in a new line only between its words', (text, parts) => {
  // Act / Assert
  expect(splitAtBreaks(text)).toEqual(parts)
})
