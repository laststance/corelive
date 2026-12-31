import { expect, test } from 'vitest'

import { finishedTask, keptTitleLength, pageAddress } from './finishedTask'

// Value: protects=the address kept for a page; fails_when=tracking parameters or # stay, or a useful parameter is lost; no_claim=other sites' tracking names.
test('a page address loses its tracking parameters and its # part, and keeps the others', () => {
  // Act
  const address = pageAddress(
    'https://example.com/post?utm_source=mail&utm_campaign=x&fbclid=1&gclid=2&id=7&q=a%20b#comments',
  )

  // Assert
  expect(address).toBe('https://example.com/post?id=7&q=a+b')
})

// Value: protects=addresses without tracking stay as they are; fails_when=their encoding is rewritten; no_claim=none beyond protects.
test('a page address without tracking parameters stays exactly as it is', () => {
  // Act
  const address = pageAddress('https://example.com/search?q=a%20b&empty')

  // Assert
  expect(address).toBe('https://example.com/search?q=a%20b&empty')
})

// Value: protects=which tabs can be added; fails_when=a Chrome page or file is taken for a web page; no_claim=what Chrome reports for its own pages.
test.each([undefined, 'chrome://extensions/', 'file:///Users/ann/notes.html'])(
  '%s is not a web page',
  (url) => {
    // Act
    const address = pageAddress(url)

    // Assert
    expect(address).toBeNull()
  },
)

// Value: protects=long addresses; fails_when=an address is cut in the middle and leads nowhere; no_claim=that the short address opens the same page.
test('an address of more than 200 characters is cut at its ?, or left out when it is still longer', () => {
  // Act
  const cut = pageAddress(`https://example.com/list?state=${'s'.repeat(200)}`)
  const leftOut = pageAddress(`https://example.com/${'p'.repeat(200)}`)

  // Assert
  expect(cut).toBe('https://example.com/list')
  expect(leftOut).toBe('')
})

// Value: protects=the task's text; fails_when=line breaks from a title reach the task, or parts get lost; no_claim=none beyond protects.
test('a finished task is the title on one line, then the address', () => {
  // Act
  const task = finishedTask('  How trees\n  grow ', 'https://example.com/trees')

  // Assert
  expect(task).toBe('How trees grow https://example.com/trees')
})

// Value: protects=the 255 character limit; fails_when=a long title pushes the address out or an emoji is cut in half; no_claim=how the title reads after the cut.
test('a long title is shortened so that the task has at most 255 characters and the whole address', () => {
  // Act
  const task = finishedTask('🌲'.repeat(200), 'https://example.com/trees')

  // Assert
  expect(task).toBe(`${'🌲'.repeat(114)}… https://example.com/trees`)
  expect(task).toHaveLength(255)
})

// Value: protects=a page without a title; fails_when=the task starts with a space or is refused as empty; no_claim=none beyond protects.
test('a page without a title is added by its address alone', () => {
  // Act
  const task = finishedTask(' ', 'https://example.com/')

  // Assert
  expect(task).toBe('https://example.com/')
})

// Value: protects=long titles with emoji; fails_when=the popup promises more characters than the task keeps, or an emoji made of several parts is cut; no_claim=none beyond protects.
test('the number of kept characters counts an emoji as one, and none is cut in half', () => {
  // Arrange — each family emoji takes 11 of the 231 places beside this address.
  const title = '👨‍👩‍👧‍👦'.repeat(30)
  const address = 'https://example.com/trees'

  // Act
  const task = finishedTask(title, address)

  // Assert
  expect(keptTitleLength(title, address)).toBe(20)
  expect(task).toBe(`${'👨‍👩‍👧‍👦'.repeat(20)}… https://example.com/trees`)
})

// Value: protects=a password in an address; fails_when=it is written into a finished task, which syncs; no_claim=secrets in the path or the parameters, which the popup shows before the page is added.
test('a page address loses the name and password in it', () => {
  // Act
  const address = pageAddress('https://me:secret@example.com/x?id=1')

  // Assert
  expect(address).toBe('https://example.com/x?id=1')
})
