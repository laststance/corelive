import type { Metadata } from 'next'

import { cn } from '@/lib/utils'

import { AnswerGroups, type AnswerGroup } from '../_components/AnswerGroups'
import { CodeLine } from '../_components/CodeLine'
import { SITE_WIDTH_CLASS } from '../_components/siteWidth'
import { TEXT_LINK_CLASS } from '../_components/textLink'
import { REPOSITORY_URL } from '../download/releasesUrl'

export const metadata: Metadata = {
  title: 'Privacy',
  description:
    'What CoreLive keeps, where it is, who can see it, and how you delete it.',
  alternates: { canonical: '/privacy' },
}

/** Day of the last change of the facts below. Change it together with them. */
const LAST_CHANGED = { iso: '2027-01-01', text: 'January 1, 2027' }

/** Each answer states what the code does. A change of the code that makes one wrong changes this page. */
const ANSWER_GROUPS: readonly AnswerGroup[] = [
  {
    title: 'On your Mac',
    answers: [
      {
        question: 'What stays on the Mac?',
        answer: (
          <>
            Everything, as long as you do not sign in: your notes, finished
            lines, categories, and settings. They are in the folder below. A
            file that you open or save stays where you put it.
            <CodeLine label="Copy the folder">
              ~/Library/Application Support/CoreLive
            </CodeLine>
          </>
        ),
      },
      {
        question: 'What does the app send without an account?',
        answer:
          'One question to GitHub, shortly after the start and every four hours: is there a new version? The question carries a random number, which the software for updates adds and which stays the same. The app has no analytics and sends no crash reports.',
      },
      {
        question: 'What about AI agents?',
        answer:
          'An agent that you connect can read and change your writing on your Mac. It may send what it reads to the company that runs its model. That company’s rules apply there.',
      },
    ],
  },
  {
    title: 'In your account',
    answers: [
      {
        question: 'What goes to the account when I connect a Mac?',
        answer:
          'The text, time, time zone, and category of each finished line, also of the earlier ones. The names and colors of your categories. A random number that stands for the Mac.',
      },
      {
        question: 'What else is in it?',
        answer:
          'Your email address and the name that you signed up with, your skills, and the theme that you chose.',
      },
      {
        question: 'What never goes there?',
        answer:
          'The text of your notes and files, your daily lines, and the settings of the app.',
      },
      {
        question: 'What happens to a line that I undo?',
        answer:
          'CoreLive Dashboard no longer shows it. Its text stays in the account, marked as undone, so that your Macs agree on it. It goes away with the account.',
      },
    ],
  },
  {
    title: 'On this website',
    answers: [
      {
        question: 'Does reading these pages leave a trace?',
        answer:
          'The public pages set no cookies and have no analytics and no ads. The server sees the address of your connection, as every website does. The help remembers your last search and the pages that you read there. That stays in the tab of your browser, and goes away with it.',
      },
      {
        question: 'What is stored when I sign in?',
        answer:
          'Cookies that keep you signed in, one with your time zone, and one that remembers the sidebar. The browser also keeps a copy of your finished lines and categories, so that CoreLive Dashboard opens faster. The copy goes away when you log out.',
      },
    ],
  },
  {
    title: 'Who else has it',
    answers: [
      {
        question: 'Which companies does CoreLive use?',
        answer:
          'Clerk does the sign-in and has your email address, your name, and your sign-ins. If you sign in with Google, Google knows that you do. Vercel runs this website and keeps a log of requests for a limited time. Neon keeps the database with your account. GitHub gives you the app and its updates, and shows what you write in a problem report to everyone.',
      },
      {
        question: 'Who can read my finished lines?',
        answer: (
          <>
            You, and the people who run CoreLive at Laststance.io, because the
            account is not encrypted against them. CoreLive gives them to nobody
            else. You can check that in{' '}
            <a href={REPOSITORY_URL} className={TEXT_LINK_CLASS}>
              the source code
            </a>
            .
          </>
        ),
      },
    ],
  },
  {
    title: 'Delete it',
    answers: [
      {
        id: 'delete-account',
        question: 'How do I delete my account?',
        answer:
          'In CoreLive Dashboard, open Settings and press Delete account. The finished lines and everything else in the account are deleted first, and then the sign-in. Only the random number of the account and the time of the deletion stay, so that an old sign-in cannot bring it back. The number also stays in a cookie of your browser, so that no open tab keeps your lines. Neon keeps older states of the database for a limited time, and the account goes away there too when that time ends.',
      },
      {
        question: 'How do I delete what is on my Mac?',
        answer:
          'If you use the Chrome extension, turn it off in the settings first. Then quit CoreLive, drag it from Applications to the Trash, and delete the folder that is named above. Files that you saved elsewhere stay.',
      },
    ],
  },
]

/** What CoreLive keeps about a person, in the words of the start page. */
export default function PrivacyPage() {
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'pb-12 pt-16 md:pb-16 md:pt-24')}>
      <h1 className="type-h1 text-balance">Privacy</h1>
      <p className="type-lead mt-4 max-w-[50ch] text-pretty text-muted-foreground">
        Your writing is on your Mac. It goes to an account only when you sign in
        and connect the Mac.
      </p>
      <AnswerGroups groups={ANSWER_GROUPS} heading="h2" />
      <p className="type-small mt-6 text-muted-foreground">
        Last changed on{' '}
        <time dateTime={LAST_CHANGED.iso}>{LAST_CHANGED.text}</time>.
      </p>
    </div>
  )
}
