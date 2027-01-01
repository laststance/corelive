import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import sharp from 'sharp'
import { expect, test } from 'vitest'

import { ARTICLES, helpAddresses } from '../../web/src/app/(site)/help/_content'
import { MAC_SETTINGS } from '../../web/src/app/(site)/help/_content/reference/macSettings'
import { CORELIVE_SENTENCE } from '../../web/src/app/(site)/sentence'

const repository = join(__dirname, '../../..')
const extension = join(repository, 'apps/desktop/chrome-extension')
const read = (path: string): string => readFileSync(path, 'utf8')
const listing = read(join(extension, 'store/listing.md'))
const manifest = JSON.parse(read(join(extension, 'manifest.json'))) as {
  name: string
  description: string
  homepage_url: string
  permissions: string[]
}

/** Gives the text that a person copies into one field of the dashboard. */
function field(name: string): string {
  const [, part = ''] = listing.split(`\n### ${name}\n`)
  const text = /```text\n([\s\S]*?)\n```/.exec(part.split('\n### ')[0]!)?.[1]
  if (!text) throw new Error(`listing.md has no text for ${name}`)
  return text
}

// Value: protects=the review of the store; fails_when=a permission is new and nobody says why, or a reason stays for one that is gone; no_claim=that the reason is good.
test('each permission of the extension has its reason in the listing', () => {
  // Act
  const reasons = [...listing.matchAll(/^### (\S+) justification$/gm)].map(
    ([, permission]) => permission,
  )

  // Assert
  expect(reasons).toEqual(['activeTab', 'nativeMessaging', 'storage'])
  expect(manifest.permissions).toEqual([
    'activeTab',
    'nativeMessaging',
    'storage',
  ])
})

// Value: protects=copying each text whole; fails_when=the dashboard cuts one or refuses it; no_claim=a limit that the store changes.
test('each text fits into its field of the dashboard', () => {
  // Assert
  expect(manifest.name.length).toBeLessThanOrEqual(75)
  expect(manifest.description.length).toBeLessThanOrEqual(132)
  expect(field('Description').length).toBeLessThanOrEqual(16_000)
  for (const name of [
    'Single purpose description',
    'activeTab justification',
    'nativeMessaging justification',
    'storage justification',
  ])
    expect(field(name).length).toBeLessThanOrEqual(1000)
  expect(field('Additional instructions').length).toBeLessThanOrEqual(500)
})

// Value: protects=the upload of the pictures; fails_when=one is missing, has another size, or is transparent; no_claim=what it shows.
test.each([
  ['1-add-the-page.png', 1280, 800],
  ['2-finished-lines.png', 1280, 800],
  ['3-your-year.png', 1280, 800],
  ['4-what-it-takes.png', 1280, 800],
  ['promo-small.png', 440, 280],
  ['promo-marquee.png', 1400, 560],
])(
  'the picture %s has the size that the store asks for',
  async (name, width, height) => {
    // Act
    const picture = await sharp(join(extension, 'store', name)).metadata()

    // Assert
    expect(listing).toContain(name)
    expect(picture).toMatchObject({
      format: 'png',
      width,
      height,
      hasAlpha: false,
    })
  },
)

// Value: protects=somebody who has no CoreLive, or no Mac; fails_when=the first words do not say what is needed, or the listing says something else of CoreLive than the website; no_claim=that they are read.
test('the first sentence says that CoreLive for Mac is needed', () => {
  // Act
  const description = field('Description')

  // Assert
  expect(description.split(/\.\s/)[0]).toBe(
    'This button adds the page you just read to your finished lines, and it needs CoreLive for Mac',
  )
  expect(description).toContain(CORELIVE_SENTENCE)
})

// Value: protects=the trust in what the extension takes; fails_when=the listing and the privacy page say different things, for which the store removes an extension; no_claim=that both are true, which popup.test.ts and finishedTask.test.ts cover in part.
test('the listing and the privacy page say the same about what the extension takes', () => {
  // Act
  const [, taken = ''] = field('Description').split('WHAT IT TAKES\n')
  const [paragraph = ''] = taken.split('\n')

  // Assert
  expect(paragraph).toMatch(/^Nothing, until you open it/)
  expect(
    read(join(repository, 'apps/web/src/app/(site)/privacy/page.tsx')),
  ).toContain(paragraph)
})

// Value: protects=the promise of the owner about who reads lines; fails_when=the listing and the privacy page promise different things; no_claim=that people keep it.
test('the listing and the privacy page make the same promise about who reads lines', () => {
  // Arrange
  const promise =
    'People and AI read your lines only when you ask for it, for security, or when the law requires it. CoreLive does not sell your data, and does not use it for any other purpose or to judge your credit.'
  const page = read(
    join(repository, 'apps/web/src/app/(site)/privacy/page.tsx'),
  ).replace(/\s+/g, ' ')

  // Assert
  expect(field('Description')).toContain(promise)
  expect(page).toContain(promise)
})

// Value: protects=knowing who gets a finished line; fails_when=one of the two leaves out a company or the AI agents, or says again that nobody else gets lines; no_claim=that the list is complete, which a person has to check when a company is added.
test('the listing and the privacy page name the same receivers of lines', () => {
  // Arrange
  const receivers =
    'CoreLive gives your lines only to Vercel and Neon, the companies that run the website and the database, and to an AI agent that you connect.'

  // Act
  const description = field('Description')
  const page = read(
    join(repository, 'apps/web/src/app/(site)/privacy/page.tsx'),
  ).replace(/\s+/g, ' ')

  // Assert
  expect(description).toContain(receivers)
  expect(page).toContain(receivers)
  expect(page).not.toMatch(/to nobody else/)
})

// Value: protects=knowing that AI agents read pages from Chrome, before the extension is added; fails_when=the description of the store or the privacy page leaves it out, or the two differ; no_claim=that the person reads it.
test('the listing and the privacy page say the same about the Limited Use requirements and about AI agents', () => {
  // Act
  const description = field('Description')
  const page = read(
    join(repository, 'apps/web/src/app/(site)/privacy/page.tsx'),
  )
    .replace(/<[^>]*>/g, '')
    .replaceAll("{' '}", ' ')
    .replace(/\s+/g, ' ')

  // Assert
  for (const text of [description, page]) {
    expect(text).toContain(
      'What CoreLive does with the data that the extension takes follows the Limited Use requirements of the Chrome Web Store',
    )
    expect(text).toContain(
      'An AI agent that you connect can read these lines too, and may send them to the company that runs its model. That company’s rules apply there.',
    )
  }
  expect(field('nativeMessaging justification')).toContain(
    'An AI agent that the user connects to the app can read the line too, and may send it to the company that runs its model.',
  )
})

// Value: protects=the decision to connect an agent or Chrome; fails_when=one of these articles no longer says it before its steps; no_claim=the sentence in Settings, which AgentsSettings.test.tsx covers.
test.each(['ai-agents', 'cursor', 'chrome'])(
  'the help article %s says before its steps that an agent reads lines from Chrome and may send them on',
  (slug) => {
    // Act
    const before = ARTICLES.find((article) => article.slug === slug)?.before

    // Assert
    expect(before).toMatch(/Chrome|these lines/)
    expect(before).toMatch(
      /may send (?:what it reads|them) to the company that runs its model/,
    )
  },
)

// Value: protects=somebody who looks for the switch, above all a reviewer of the store; fails_when=the listing names a section that Settings does not have any more; no_claim=where in the section the switch stands.
test('the listing finds the switch in the section of Settings that has it', () => {
  // Arrange
  const sections = MAC_SETTINGS.groups
    .filter(({ entries }) =>
      entries.some(({ name }) => name === 'Chrome extension'),
    )
    .map(({ title }) => title)

  // Assert
  expect(sections).toEqual(['Connections'])
  expect(field('Description')).toContain(
    'The switch “Chrome extension”, in CoreLive under Settings ▸ Connections',
  )
  expect(field('Additional instructions')).toContain(
    'choose CoreLive > Settings, then Connections. Turn on “Chrome extension”.',
  )
})

// Value: protects=the way to help, from the store and from the extension; fails_when=a link leaves www.corelive.app or its page is gone; no_claim=that the website answers.
test('every link of the listing and of the extension leads to a page of www.corelive.app', () => {
  // Arrange
  const pages = new Set(['/download', '/privacy', ...helpAddresses()])
  const popup = read(join(extension, 'popup.html'))
  const fields = [...listing.matchAll(/```text\n([\s\S]*?)\n```/g)].map(
    ([, text]) => text,
  )

  // Act
  const links = [manifest.homepage_url, popup, ...fields]
    .join('\n')
    .match(/https?:\/\/[^\s"<>]+/g)!

  // Assert
  expect(links).toEqual(
    expect.arrayContaining([
      'https://www.corelive.app/help/chrome',
      'https://www.corelive.app/help/chrome-does-not-add',
    ]),
  )
  for (const link of links) {
    const { origin, pathname } = new URL(link)
    expect(origin).toBe('https://www.corelive.app')
    expect(pages).toContain(pathname)
  }
})
