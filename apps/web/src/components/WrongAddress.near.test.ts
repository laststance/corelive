import { expect, test } from 'vitest'

import { findNearestPage, readAddress } from './WrongAddress'

// Value: protects=one press after a typing mistake; fails_when=a near address gets no page, or a far one gets a page that nobody meant; no_claim=addresses that are added later.
test.each([
  ['/skil-tree', '/exp'],
  ['/skills', '/exp'],
  ['/exp+', '/exp'],
  ['/Settings/', '/settings'],
  // A space comes along with a copied address.
  ['/settings%20', '/settings'],
  ['/home%C2%A0', '/home'],
  ['/hom', '/home'],
  ['/downlaod', '/download'],
  ['/blog', undefined],
  ['/sign-in', '/login'],
  ['/sign-im', '/login'],
  ['/jurnal', '/home'],
  ['/dashboard', '/home'],
  ['/hlep', '/help'],
  ['/hoem', '/home'],
  ['/docs', '/help'],
  ['/loge', undefined],
  ['/api', undefined],
  ['/note', undefined],
  ['/me', undefined],
  ['/', undefined],
])('"%s" leads to %s', (pathname, href) => {
  // Act
  const page = findNearestPage(pathname)

  // Assert
  expect(page?.href).toBe(href)
})

test.each([
  ['/%E3%81%82%E3%81%84', '/あい'],
  ['/100%', '/100%'],
  ['/home%20', '/home%20'],
  ['/home%2520', '/home%2520'],
  ['/ho%CD%8Fme', '/ho%CD%8Fme'],
  ['/ho%E2%80%8Bme', '/ho%E2%80%8Bme'],
])('"%s" is written as "%s"', (pathname, address) => {
  // Act
  const text = readAddress(pathname)

  // Assert
  expect(text).toBe(address)
})
