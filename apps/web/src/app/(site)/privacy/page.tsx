import type { Metadata } from 'next'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import { AnswerGroups, type AnswerGroup } from '../_components/AnswerGroups'
import { CodeLine } from '../_components/CodeLine'
import { SITE_WIDTH_CLASS } from '../_components/siteWidth'
import { STANDALONE_LINK_CLASS, TEXT_LINK_CLASS } from '../_components/textLink'
import { REPOSITORY_URL } from '../download/releasesUrl'

export const metadata: Metadata = {
  title: 'Privacy',
  description:
    'What CoreLive keeps, where it is, who can see it, and how you delete it.',
  alternates: { canonical: '/privacy' },
}

/** What changed for a reader, newest first. A change of the facts below adds a day here. */
const CHANGES = [
  {
    iso: '2027-01-01',
    day: 'January 1, 2027',
    what: 'The first version of this page. Later that day it got the answer about the Chrome extension, and it says more exactly what the sign-in page stores. It also says when people and AI read your lines, who gets them, and which requirements the use of the data from the Chrome extension follows. The names of skills are gone from it, because CoreLive has deleted them: EXP+ took the place of Skill Tree.',
  },
] as const

/** Every change of this page, for whoever wants to know what is different. */
const HISTORY_URL = `${REPOSITORY_URL}/commits/main/apps/web/src/app/(site)/privacy/page.tsx`

/** The rules of the Chrome Web Store for whoever takes data from a browser. */
const STORE_POLICY_URL =
  'https://developer.chrome.com/docs/webstore/program-policies/limited-use'

/** The companies that see something, each with what it does and what it knows. */
const COMPANIES = [
  {
    name: 'Clerk',
    does: 'does the sign-in, so it has your email address, your name, and your sign-ins. It uses Cloudflare to keep robots away.',
  },
  {
    name: 'Google',
    does: 'knows that you sign in to CoreLive, if you use your Google account for it.',
  },
  {
    name: 'Vercel',
    does: 'runs this website, and keeps a log of the requests for 30 days at most.',
  },
  {
    name: 'Neon',
    does: 'keeps the database with your account, and its earlier states for 30 days at most.',
  },
  {
    name: 'GitHub',
    does: 'gives you the app and its updates, and sees the address of your connection then. It shows what you write in a problem report to everyone.',
  },
] as const

/** Each answer states what the code does. A change of the code that makes one wrong changes this page. */
const ANSWER_GROUPS: readonly (AnswerGroup & { id: string })[] = [
  {
    title: 'On your Mac',
    id: 'mac',
    answers: [
      {
        id: 'folder',
        question: 'What stays on the Mac?',
        answer: (
          <>
            Your notes, your files and your settings. Your finished lines and
            categories stay too, and when you connect an account, a copy of them
            goes there. All of it is in the folder below, but a file that you
            open or save stays where you put it. To see the folder, choose Go ▸
            Go to Folder… in Finder, and paste it.
            <CodeLine label="Copy the folder">
              ~/Library/Application Support/CoreLive
            </CodeLine>
          </>
        ),
      },
      {
        question: 'What does the app send without an account?',
        answer:
          'One question to GitHub, shortly after the start and every four hours: is there a new version? The question carries a random number, always the same one. CoreLive does not use it, and it does not say who you are. GitHub also sees the address of your connection. The app has no analytics and sends no crash reports.',
      },
      {
        question: 'What does the Chrome extension take?',
        answer: (
          <>
            {
              'Nothing, until you open it with its button or with ⌥⇧K. Then it shows you the title and the address of the page, and Add to finished makes a finished line of both. It reads nothing else on the page, and it does not know which other pages you visit. Look at the address first, because some hold a private link. It leaves out a name and a password in front of the address, what stands behind #, and codes such as utm_source. When the address is still longer than 200 characters, it also leaves out what stands behind “?”, or the whole address. Like every finished line, it goes to your account when you connect one. Chrome itself keeps only the category that you chose last.'
            }
            <p className="mt-1.5">
              What CoreLive does with the data that the extension takes follows
              the{' '}
              <a href={STORE_POLICY_URL} className={TEXT_LINK_CLASS}>
                Limited Use requirements of the Chrome Web Store
              </a>
              . An AI agent that you connect can read these lines too, and may
              send them to the company that runs its model. That company’s rules
              apply there.
            </p>
          </>
        ),
      },
      {
        question: 'What about AI agents?',
        answer:
          'An agent that you connect can read and change your writing on your Mac, also the lines that you added from Chrome. Devin CLI also uses the connection of Claude Code. An agent may send what it reads to the company that runs its model. That company’s rules apply there.',
      },
    ],
  },
  {
    title: 'In your account',
    id: 'account',
    answers: [
      {
        question: 'What goes to the account when I connect a Mac?',
        answer:
          'The text, time, time zone, and category of each finished line, also of the earlier ones. The names and colors of your categories. A random number that stands for the Mac.',
      },
      {
        question: 'What else is in my account?',
        answer:
          'Your email address and the name that you signed up with, and the theme that you chose.',
      },
      {
        question: 'What never goes to my account?',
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
    id: 'website',
    answers: [
      {
        question: 'Does reading these pages leave a trace?',
        answer:
          'The public pages set no cookies and have no analytics and no ads. The server sees the address of your connection, as every website does. The help remembers your last search and the pages that you read there. That stays in the tab of your browser, and goes away with it.',
      },
      {
        question: 'What is stored when I sign in?',
        answer:
          'Cookies that keep you signed in, one with your time zone, and one that remembers the sidebar. The sign-in page sets some already before you sign in: they belong to Clerk and to Cloudflare, which keeps robots away from it. The browser also keeps a copy of your finished lines and categories, so that CoreLive Dashboard opens faster. The copy goes away when you sign out.',
      },
    ],
  },
  {
    title: 'Who else has it',
    id: 'others',
    answers: [
      {
        question: 'Which companies does CoreLive use?',
        answer: (
          <ul className="list-disc space-y-1.5 pl-5">
            {COMPANIES.map(({ name, does }) => (
              <li key={name}>
                {name} {does}
              </li>
            ))}
          </ul>
        ),
      },
      {
        question: 'Who can read my finished lines?',
        answer: (
          <>
            You, and the people who run CoreLive at Laststance.io, who can read
            them in the database. People and AI read your lines only when you
            ask for it, for security, or when the law requires it. CoreLive does
            not sell your data, and does not use it for any other purpose or to
            judge your credit. CoreLive gives your lines only to Vercel and
            Neon, the companies that run the website and the database, and to an
            AI agent that you connect. You can check that in{' '}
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
    id: 'delete',
    answers: [
      {
        id: 'delete-account',
        question: 'How do I delete my account?',
        answer: (
          <>
            In{' '}
            <Link href="/settings" className={TEXT_LINK_CLASS}>
              the settings of CoreLive Dashboard
            </Link>
            :
            <ol className="mt-1.5 list-decimal space-y-1.5 pl-5">
              <li>
                Press Download as text, to keep a copy of your finished lines.
              </li>
              <li>
                Press Delete account. Nobody can undo that. If the last step
                does not work, the page says so, and you press it again.
              </li>
            </ol>
            <p className="mt-1.5">
              The notes and finished lines on your Macs stay. Some older lines
              say “The text of this line is on CoreLive Dashboard”. Their words
              are only in the account, and then they are gone.
            </p>
            <Link href="/help/delete-account" className={STANDALONE_LINK_CLASS}>
              Every step
            </Link>
          </>
        ),
      },
      {
        question: 'What stays after I delete my account?',
        answer: (
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              The random number of the account and the time of the deletion, so
              that an old sign-in cannot bring it back. A Mac that was connected
              asks with that number whether the account was deleted.
            </li>
            <li>
              The same number in your browser, so that it does not show your
              lines again.
            </li>
            <li>
              Earlier states of the database at Neon, for 30 days at most.
            </li>
          </ul>
        ),
      },
      {
        question: 'How do I get a copy of my data?',
        answer: (
          <>
            Download as text, in the settings of CoreLive Dashboard, gives you
            every finished line in one file. On your Mac,{' '}
            <a href="#folder" className={TEXT_LINK_CLASS}>
              the folder of CoreLive
            </a>{' '}
            has everything but the files that you saved elsewhere.
          </>
        ),
      },
      {
        question: 'How do I delete what is on my Mac?',
        answer: (
          <>
            First{' '}
            <Link href="/help/remove" className={TEXT_LINK_CLASS}>
              remove CoreLive
            </Link>
            , and then delete{' '}
            <a href="#folder" className={TEXT_LINK_CLASS}>
              its folder
            </a>
            . All your notes go with it. Files that you saved elsewhere stay.
          </>
        ),
      },
    ],
  },
  {
    title: 'Changes',
    id: 'changes',
    answers: [
      {
        question: 'What changed on this page?',
        answer: (
          <>
            <ul className="space-y-1.5">
              {CHANGES.map(({ iso, day, what }) => (
                <li key={iso}>
                  <time dateTime={iso}>{day}</time>: {what}
                </li>
              ))}
            </ul>
            <a href={HISTORY_URL} className={STANDALONE_LINK_CLASS}>
              Every word that changed, on GitHub
            </a>
          </>
        ),
      },
    ],
  },
  {
    title: 'Ask us',
    id: 'ask',
    answers: [
      {
        question: 'Who can I ask?',
        answer: (
          <>
            The people who make CoreLive, in public on GitHub. Leave out your
            email address and your lines there, because everybody can read it.{' '}
            <Link href="/help/report-a-problem" className={TEXT_LINK_CLASS}>
              How to report a problem, and what you can do without a GitHub
              account
            </Link>
          </>
        ),
      },
    ],
  },
]

/** What CoreLive keeps about a person, in the words of the start page. */
export default function PrivacyPage() {
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'pt-16 pb-12 md:pt-24 md:pb-16')}>
      <h1 className="type-h1 text-balance">Privacy</h1>
      <p className="mt-4 max-w-[50ch] type-lead text-pretty text-muted-foreground">
        Your notes stay on your Mac, unless you connect an AI agent that reads
        them. Your finished lines go to an account only when you connect one,
        and then the people who run CoreLive can read them.
      </p>
      <p className="mt-4 type-small text-muted-foreground">
        Last changed on <time dateTime={CHANGES[0].iso}>{CHANGES[0].day}</time>.{' '}
        <a href="#changes" className={STANDALONE_LINK_CLASS}>
          What changed
        </a>
      </p>
      <nav aria-label="On this page" className="mt-8">
        <ul className="flex flex-wrap gap-x-6 gap-y-2 type-body">
          {ANSWER_GROUPS.map(({ id, title }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className={cn(
                  TEXT_LINK_CLASS,
                  'inline-flex items-center pointer-coarse:min-h-11',
                )}
              >
                {title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <AnswerGroups groups={ANSWER_GROUPS} heading="h2" />
      <p className="mt-6 type-body">
        <a href="#top" className={STANDALONE_LINK_CLASS}>
          Back to the top
        </a>
      </p>
    </div>
  )
}
