import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'

import PrivacyPage from './page'

afterEach(cleanup)

test('a visitor learns what an account holds, who can read it and how to delete it', () => {
  // Arrange / Act
  render(<PrivacyPage />)

  // Assert
  expect(
    screen.getByRole('heading', { level: 1, name: 'Privacy' }),
  ).toBeVisible()
  expect(
    screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual([
    'On your Mac',
    'In your account',
    'On this website',
    'Who else has it',
    'Delete it',
    'Changes',
    'Ask us',
  ])
  expect(
    screen.getByText(
      'The text of your notes and files, your daily lines, and the settings of the app.',
    ),
  ).toBeVisible()
  // The copy comes before the button that nobody can undo.
  const answer = screen.getByText('How do I delete my account?').nextSibling
  expect(answer).toBeVisible()
  expect(answer?.textContent).toBe(
    'In the settings of CoreLive Dashboard:Press Download as text, to keep a copy of your finished lines.Press Delete account. Nobody can undo that. If the last step does not work, the page says so, and you press it again.The notes and finished lines on your Macs stay. Some older lines say “The text of this line is on CoreLive Dashboard”. Their words are only in the account, and then they are gone.Every step',
  )
  expect(screen.getByRole('link', { name: 'Every step' })).toHaveAttribute(
    'href',
    '/help/delete-account',
  )
})

test('a visitor reaches each part of the page by its own address', () => {
  // Arrange / Act
  const { container } = render(<PrivacyPage />)

  // Assert
  const links = within(
    screen.getByRole('navigation', { name: 'On this page' }),
  ).getAllByRole('link')
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '#mac',
    '#account',
    '#website',
    '#others',
    '#delete',
    '#changes',
    '#ask',
  ])
  for (const link of links)
    expect(
      container.querySelector(link.getAttribute('href')!)?.textContent,
    ).toContain(link.textContent)
})

test('a visitor learns what the Chrome extension reads, and where the folder is', () => {
  // Arrange / Act
  const { container } = render(<PrivacyPage />)

  // Assert
  expect(
    screen.getByText(
      'Nothing, until you open it with its button or with ⌥⇧K. Then it shows you the title and the address of the page, and Add to finished makes a finished line of both. It reads nothing else on the page, and it does not know which other pages you visit. Look at the address first, because some hold a private link. It leaves out a name and a password in front of the address, what stands behind #, and codes such as utm_source. When the address is still longer than 200 characters, it also leaves out what stands behind “?”, or the whole address. Like every finished line, it goes to your account when you connect one. Chrome itself keeps only the category that you chose last.',
    ),
  ).toBeVisible()
  const folder = container.querySelector('#folder')
  expect(folder).toHaveTextContent('~/Library/Application Support/CoreLive')
  expect(
    screen.getByRole('link', { name: 'the folder of CoreLive' }),
  ).toHaveAttribute('href', '#folder')
})

// Value: protects=the place of the extension in the Chrome Web Store, which asks for this sentence; fails_when=the sentence is gone, says something else, or its link leads elsewhere; no_claim=that CoreLive keeps to the rules, which a person has to check.
test('the answer about the Chrome extension says that it keeps to the Limited Use requirements, and leads to them', () => {
  // Arrange / Act
  render(<PrivacyPage />)

  // Assert
  const answer = screen.getByRole('heading', {
    name: 'What does the Chrome extension take?',
  }).nextElementSibling as HTMLElement
  const policy = within(answer).getByRole('link', {
    name: 'Limited Use requirements of the Chrome Web Store',
  })
  expect(policy).toBeVisible()
  expect(policy).toHaveAttribute(
    'href',
    'https://developer.chrome.com/docs/webstore/program-policies/limited-use',
  )
  expect(policy.parentElement?.textContent).toBe(
    'What CoreLive does with the data that the extension takes follows the Limited Use requirements of the Chrome Web Store. An AI agent that you connect can read these lines too, and may send them to the company that runs its model. That company’s rules apply there.',
  )
  expect(
    screen.getByRole('heading', { name: 'What about AI agents?' })
      .nextElementSibling,
  ).toHaveTextContent(
    'An agent that you connect can read and change your writing on your Mac, also the lines that you added from Chrome. Devin CLI also uses the connection of Claude Code. An agent may send what it reads to the company that runs its model. That company’s rules apply there.',
  )
})

test('each question is a heading with an address of its own', () => {
  // Arrange / Act
  const { container } = render(<PrivacyPage />)

  // Assert
  const questions = screen.getAllByRole('heading', { level: 3 })
  expect(questions.length).toBeGreaterThan(10)
  const addresses = questions.map((question) => question.parentElement?.id)
  expect(addresses).not.toContain('')
  expect(new Set(addresses).size).toBe(addresses.length)
  expect(
    container.querySelector('#who-can-read-my-finished-lines h3'),
  ).toHaveTextContent('Who can read my finished lines?')
})
