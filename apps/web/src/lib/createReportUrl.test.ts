import { expect, test } from 'vitest'

import { createReportUrl } from './createReportUrl'

// Value: protects=a public report holds no name and no token from an address; fails_when=anything but the first part of one of our own addresses is written into it; no_claim=what a person adds to the report.
test.each([
  ['/oauth/4f2a-secret', '/oauth/…'],
  ['/home', '/home'],
  ['/', '/'],
  ['/hana@example.com', 'not shown here, because it can be private'],
  ['/hana@example.com/private', 'not shown here, because it can be private'],
  ['/home%2FCall%20the%20doctor', 'not shown here, because it can be private'],
])('a report about "%s" says: %s', (address, written) => {
  // Act
  const url = createReportUrl('A page could not open', {
    Page: address,
    Code: undefined,
  })

  // Assert
  expect(new URL(url).searchParams.get('body')).toBe(
    `Page: ${written}\n\nWhat I did before:`,
  )
})
