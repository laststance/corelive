import {
  RELEASE_STAGE,
  RELEASE_STAGE_NOTE,
  withStage,
} from '@corelive/desktop-contract/release-stage'
import type { Metadata } from 'next'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import { AnswerGroups, type AnswerGroup } from '../_components/AnswerGroups'
import { AppPicture } from '../_components/AppPicture'
import { ClosingDownload } from '../_components/ClosingDownload'
import { CodeLine } from '../_components/CodeLine'
import { DownloadButton } from '../_components/DownloadButton'
import { SITE_WIDTH_CLASS } from '../_components/siteWidth'
import { STANDALONE_LINK_CLASS, TEXT_LINK_CLASS } from '../_components/textLink'
import yearDark from '../_landing/pictures/year-dark.webp'
import yearLight from '../_landing/pictures/year-light.webp'
import { CORELIVE_SENTENCE } from '../sentence'

import { formatReleaseDay } from './formatRelease'
import { InstallSteps } from './InstallSteps'
import { getReleaseForPage, type MacRelease } from './latestMacRelease'
import { ALL_RELEASES_URL, REPOSITORY_URL } from './releasesUrl'

export const metadata: Metadata = {
  title: 'Download for Mac',
  description:
    'Download CoreLive for Macs with Apple silicon and macOS 13 or later. Free, with no account.',
  alternates: { canonical: '/download' },
}

/**
 * The three steps as one command, one row for each part. The address always gives the newest file.
 * It is for the first install only: `ditto` over an older app would leave files of both versions.
 */
const INSTALL_COMMAND = [
  'test ! -e /Applications/CoreLive.app',
  'curl -fL -o /tmp/CoreLive.dmg https://corelive.app/download/mac',
  'hdiutil attach -quiet -nobrowse -mountpoint /tmp/CoreLive /tmp/CoreLive.dmg',
  'ditto /tmp/CoreLive/CoreLive.app /Applications/CoreLive.app',
  'hdiutil detach -quiet /tmp/CoreLive',
  'open /Applications/CoreLive.app',
].join(' &&\n')

/** What a careful person asks before opening an app from the internet, and after it. */
function getAnswers(release: MacRelease | null): readonly AnswerGroup[] {
  return [
    {
      title: 'Before you install',
      answers: [
        {
          id: 'which-mac',
          question: 'Which Mac do I need?',
          answer:
            'A Mac with Apple silicon and macOS 13 or later. Choose About This Mac in the Apple menu. A line “Chip” with an Apple name, such as Apple M3, means that CoreLive runs. A line “Processor” with the name Intel means that it does not. The same window shows the version of macOS.',
        },
        {
          question: 'Who makes it, and who has checked it?',
          answer: (
            <>
              Laststance.io makes it, and{' '}
              <a href={REPOSITORY_URL} className={TEXT_LINK_CLASS}>
                the source code
              </a>{' '}
              is public. The app is signed with an Apple Developer ID, and Apple
              has checked it for harmful software. That check is called
              notarization.
            </>
          ),
        },
        {
          question: 'What if it does not open?',
          answer: (
            <>
              When macOS says that the file is damaged, delete it and download
              it again. When macOS says that this Mac or its version is not
              supported, see{' '}
              <a href="#which-mac" className={TEXT_LINK_CLASS}>
                which Mac you need
              </a>
              . For anything else, see{' '}
              <Link href="/help/does-not-open" className={TEXT_LINK_CLASS}>
                what to do when CoreLive does not open
              </Link>
              .
            </>
          ),
        },
      ],
    },
    {
      title: 'Your writing',
      answers: [
        {
          question: 'Where is my writing?',
          answer:
            'On your Mac. You can write without an account and without a connection. If you connect CoreLive Dashboard, the page in your browser that shows your year, your finished lines go to your account with their times, also the earlier ones, and so do the names and colors of your categories. The text of your notes and files stays on the Mac.',
        },
        {
          question: 'What stays when I remove the app?',
          answer: (
            <>
              Your writing. It is in the folder below until you delete it.
              Before you remove the app, turn off what works with it:{' '}
              <Link href="/help/remove" className={TEXT_LINK_CLASS}>
                how to remove CoreLive
              </Link>
              .
              <CodeLine label="Copy the folder">
                ~/Library/Application Support/CoreLive
              </CodeLine>
            </>
          ),
        },
      ],
    },
    {
      title: 'Versions',
      answers: [
        {
          question: 'How do updates work?',
          answer:
            'In your Applications folder, CoreLive looks for a new version by itself and asks before it downloads one. Anywhere else it cannot update itself, and offers to move there.',
        },
        {
          question: 'Which version is this?',
          answer: (
            <>
              {release
                ? `${withStage(release.version)}, released on ${formatReleaseDay(release.releasedAt)}. `
                : 'The newest version could not be looked up just now. '}
              <a href={ALL_RELEASES_URL} className={TEXT_LINK_CLASS}>
                All versions
              </a>
            </>
          ),
        },
      ],
    },
    {
      title: 'Terminal',
      isWide: true,
      answers: [
        {
          question: 'Can I install it with Terminal?',
          answer: (
            <>
              <p className="max-w-[56ch]">
                Yes. This command downloads the newest version, copies it to
                Applications, and opens it. When CoreLive is there already, it
                changes nothing. Open CoreLive then: it looks for a new version
                by itself, and asks before it downloads one.
              </p>
              {/* Nobody can use the long command on a phone. */}
              <div className="pointer-coarse:hidden">
                <CodeLine label="Copy the command">{INSTALL_COMMAND}</CodeLine>
              </div>
              <p className="mt-1.5 hidden pointer-coarse:block">
                Open this page on your Mac to copy it.
              </p>
            </>
          ),
        },
      ],
    },
  ]
}

/** Everything between the wish to try CoreLive and the first finished line. */
export default async function DownloadPage() {
  const release = await getReleaseForPage()
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'pt-10 pb-12 md:pb-16 lg:pt-14')}>
      <div className="grid items-center gap-x-8 gap-y-12 lg:grid-cols-[minmax(0,1fr)_480px] xl:grid-cols-[minmax(0,1fr)_560px]">
        <div>
          <h1 className="type-hero text-balance">CoreLive for Mac</h1>
          <p className="mt-4 max-w-[50ch] type-lead text-pretty text-muted-foreground sm:text-xl">
            {CORELIVE_SENTENCE} It is free.{' '}
            <Link
              href="/#done-notepad"
              className={cn(
                STANDALONE_LINK_CLASS,
                'pointer-coarse:flex pointer-coarse:w-fit',
              )}
            >
              What is a done notepad?
            </Link>
          </p>
          <div className="mt-8">
            <DownloadButton release={release} />
          </div>
          {RELEASE_STAGE ? (
            <p className="mt-4 max-w-[48ch] type-small text-pretty text-muted-foreground">
              {RELEASE_STAGE_NOTE}{' '}
              <Link
                href="/help/alpha"
                className={cn(
                  STANDALONE_LINK_CLASS,
                  'pointer-coarse:flex pointer-coarse:w-fit',
                )}
              >
                What does {RELEASE_STAGE} mean?
              </Link>
            </p>
          ) : null}
        </div>
        <figure>
          <AppPicture
            light={yearLight}
            dark={yearDark}
            isInFirstView
            width={560}
            height={618}
            alt="Your year in CoreLive for Mac: a square for each of the last 365 days, warmer with more finished lines, and below it today with its lines"
          />
          <figcaption className="mt-3 type-small text-muted-foreground">
            The real app, with a made-up year.
          </figcaption>
        </figure>
      </div>

      <h2
        id="steps"
        className="mt-20 scroll-mt-8 type-h1 text-balance md:mt-28"
      >
        Install it in three steps
      </h2>
      <InstallSteps release={release} />

      <h2
        id="questions"
        className="mt-20 scroll-mt-8 type-h1 text-balance md:mt-28"
      >
        Questions
      </h2>
      <AnswerGroups groups={getAnswers(release)} />

      <ClosingDownload release={release} />
    </div>
  )
}
