import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'vitest'

import { linkClassFor } from './roomForPicture'

const PICTURES = join(import.meta.dirname, '../_pictures')

/** Reads the width from the first bytes of a WebP file without loss, which `help:pictures` writes. */
function widthOf(file: string): number {
  const bytes = readFileSync(join(PICTURES, file))
  const kind = bytes.toString('latin1', 12, 16)
  if (kind === 'VP8X') return bytes.readUIntLE(24, 3) + 1
  if (kind === 'VP8L') return (bytes.readUInt16LE(21) & 0x3fff) + 1
  return bytes.readUInt16LE(26) & 0x3fff
}

// Value: protects=the link below a picture; fails_when=a new picture has a width that no rule knows, so the link stays
// where it enlarges nothing; no_claim=the real width on a screen, which the check in a browser covers.
test('every picture has a rule for the width from which it needs no link to its full size', () => {
  // Arrange: a picture has two pixels for each point
  const widths = readdirSync(PICTURES)
    .filter((file) => file.endsWith('.webp'))
    .map((file) => ({ file, width: widthOf(file) / 2 }))
  expect(widths.length).toBeGreaterThan(60)
  expect(widths).toContainEqual({ file: 'dashboard-light.webp', width: 872 })

  for (const { file, width } of widths)
    // Act / Assert
    expect(linkClassFor(width), file).toBe(
      width <= 240 ? null : `@min-[${width}px]:hidden`,
    )
})
