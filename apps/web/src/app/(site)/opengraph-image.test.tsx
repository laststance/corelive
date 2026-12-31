// @vitest-environment node
import { expect, test } from 'vitest'

import SharedLinkPicture from './opengraph-image'

test('a shared link has a picture in the size that messages and posts show', async () => {
  // Arrange / Act
  const response = await SharedLinkPicture()
  const picture = Buffer.from(await response.arrayBuffer())

  // Assert: a PNG file, 1200 by 630 pixels
  expect(response.headers.get('content-type')).toBe('image/png')
  expect(picture.subarray(1, 4).toString()).toBe('PNG')
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([
    1200, 630,
  ])
})
