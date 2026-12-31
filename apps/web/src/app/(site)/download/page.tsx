import { ArrowRight, Folder, HardDrive } from 'lucide-react'
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { AnswerGroups, type AnswerGroup } from '../_components/AnswerGroups'
import appIcon from '../_components/app-icon.png'
import { AppPicture } from '../_components/AppPicture'
import { ClosingDownload } from '../_components/ClosingDownload'
import { CodeLine } from '../_components/CodeLine'
import { DownloadButton } from '../_components/DownloadButton'
import { Key } from '../_components/Key'
import { SITE_WIDTH_CLASS } from '../_components/siteWidth'
import { TEXT_LINK_CLASS } from '../_components/textLink'
import editorDark from '../_landing/pictures/live-editor-dark.webp'
import editorLight from '../_landing/pictures/live-editor-light.webp'
import { CORELIVE_SENTENCE } from '../sentence'

import {
  describeDownload,
  formatFileSize,
  formatReleaseDay,
} from './formatRelease'
import { getReleaseForPage, type MacRelease } from './latestMacRelease'
import { ALL_RELEASES_URL } from './releasesUrl'

export const metadata: Metadata = {
  title: 'Download for Mac',
  description:
    'Download CoreLive for Macs with Apple silicon and macOS 13 or later. Free, with no account.',
  alternates: { canonical: '/download' },
}

/** Keeps a key and its symbol on one line. */
const NO_BREAK_SPACE = '\u00A0'

/** The three steps in one line. The address always gives the newest file. */
const INSTALL_COMMAND = [
  'curl -fL -o /tmp/CoreLive.dmg https://corelive.app/download/mac',
  'hdiutil attach -quiet -nobrowse -mountpoint /tmp/CoreLive /tmp/CoreLive.dmg',
  'ditto /tmp/CoreLive/CoreLive.app /Applications/CoreLive.app',
  'hdiutil detach -quiet /tmp/CoreLive',
  'open /Applications/CoreLive.app',
].join(' && ')

/** One of the three things a new person does between the download and the first line. */
function InstallStep({
  title,
  text,
  picture,
}: {
  title: string
  text: string
  picture: ReactNode
}) {
  return (
    <li className="flex flex-col gap-4">
      {/* The text says the same, so a screen reader skips the picture. */}
      <div aria-hidden="true" className="flex items-center lg:h-28">
        {picture}
      </div>
      <div>
        <h3 className="type-h3">{title}</h3>
        <p className="type-body mt-1 text-pretty text-muted-foreground">
          {text}
        </p>
      </div>
    </li>
  )
}

/** The downloaded file as it lies in the folder for downloads. */
function FilePicture({ release }: { release: MacRelease | null }) {
  return (
    <div className="flex w-full max-w-80 items-center gap-3 rounded-lg border px-4 py-3">
      <HardDrive className="size-8 shrink-0 stroke-1 text-muted-foreground" />
      <div className="min-w-0">
        {/* Without the version there is no true name to show. */}
        <p className="type-data truncate">
          {release ? `CoreLive-${release.version}-arm64.dmg` : 'CoreLive'}
        </p>
        <p className="type-small text-muted-foreground">
          {release ? formatFileSize(release.size) : 'Disk image'}
        </p>
      </div>
    </div>
  )
}

/** The two icons of the opened disk image. */
function DragPicture() {
  return (
    <div className="flex items-center gap-5 text-center">
      <div>
        <Image
          src={appIcon}
          alt=""
          width={60}
          height={60}
          className="mx-auto mb-1.5"
        />
        <p className="type-small">CoreLive</p>
      </div>
      <ArrowRight className="size-6 stroke-1 text-muted-foreground" />
      <div className="flex flex-col items-center">
        <Folder className="mb-1.5 size-[60px] fill-muted stroke-1 text-muted-foreground" />
        <p className="type-small">Applications</p>
      </div>
    </div>
  )
}

/** A finished line, and the two keys that finish it. */
function FinishPicture() {
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-2xl">
        - [x]{' '}
        <s className="decoration-muted-foreground decoration-2">Call Ada</s>
      </p>
      <p className="flex gap-1.5">
        <Key sign="⌘">command</Key>
        <Key>return</Key>
      </p>
    </div>
  )
}

/** What a careful person asks before opening an app from the internet, and after it. */
function getAnswers(release: MacRelease | null): readonly AnswerGroup[] {
  return [
    {
      title: 'Before you install',
      answers: [
        {
          id: 'which-mac',
          question: 'Which Mac does it need?',
          answer:
            'A Mac with an M1 chip or later and macOS 13 or later. Choose About This Mac in the Apple menu. A line “Chip” with an Apple name, such as Apple M3, means that CoreLive runs. A line “Processor” with the name Intel means that it does not. The same window shows the version of macOS.',
        },
        {
          question: 'Who has checked it?',
          answer:
            'The app is signed with an Apple Developer ID, and Apple has checked it for harmful software. That check is called notarization.',
        },
        {
          question: 'What if it does not open?',
          answer: (
            <>
              Open CoreLive from the Applications folder and not from the window
              of the downloaded file. When macOS says that the file is damaged,
              delete it and download it again. When macOS says that this Mac or
              its version is not supported, see{' '}
              <a href="#which-mac" className={TEXT_LINK_CLASS}>
                which Mac it needs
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
          question: 'Where is it?',
          answer:
            'On your Mac. You can write without an account and without a connection. If you connect CoreLive Dashboard, your finished lines go to your account with their times, also the earlier ones, and so do the names and colors of your categories. The text of your notes and files stays on the Mac.',
        },
        {
          question: 'What stays when I remove the app?',
          answer: (
            <>
              Drag CoreLive from Applications to the Trash. Your writing stays
              in this folder until you delete it.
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
            'CoreLive looks for a new version by itself and asks before it downloads one.',
        },
        {
          question: 'Which version is this?',
          answer: (
            <>
              {release
                ? `${release.version}, released on ${formatReleaseDay(release.releasedAt)}. `
                : 'The newest version could not be looked up just now. '}
              <a href={ALL_RELEASES_URL} className={TEXT_LINK_CLASS}>
                All versions
              </a>
            </>
          ),
        },
        {
          question: 'Can I install it with Terminal?',
          answer: (
            <>
              Yes. This line downloads the newest version, copies it to
              Applications, and opens it.
              <CodeLine label="Copy the command">{INSTALL_COMMAND}</CodeLine>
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
  const version = describeDownload(release)
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'pb-12 pt-16 md:pb-16 md:pt-24')}>
      <div className="grid items-center gap-x-8 gap-y-12 lg:grid-cols-[minmax(0,1fr)_480px]">
        <div>
          <h1 className="type-hero text-balance">CoreLive for Mac</h1>
          <p className="type-lead mt-4 max-w-[50ch] text-pretty text-muted-foreground">
            {CORELIVE_SENTENCE}
          </p>
          <div className="mt-8">
            <DownloadButton version={version} />
          </div>
        </div>
        <AppPicture
          light={editorLight}
          dark={editorDark}
          width={480}
          height={340}
          alt="LiveEditor with three finished lines, Send the invoice, Pay the rent and Fix the lamp, and the open line Call Ada about Friday. Below it stands Saved on this Mac."
        />
      </div>

      <h2 className="type-h1 mt-20 text-balance md:mt-28">
        Install it in three steps
      </h2>
      <ol className="mt-10 grid gap-8 lg:grid-cols-3 lg:gap-6">
        <InstallStep
          title="1. Open the file"
          text="Most browsers put it into the Downloads folder. A window with two icons opens."
          picture={<FilePicture release={release} />}
        />
        <InstallStep
          title="2. Drag CoreLive to Applications"
          text="Then open CoreLive there. When macOS asks whether you want to open an app from the internet, press Open."
          picture={<DragPicture />}
        />
        <InstallStep
          title={`3. Write a line and press ⌘${NO_BREAK_SPACE}Enter`}
          text="The window opens ready to write. Hold ⌘ (Command) and press Return, the Enter key of a Mac. The line is finished and stays where you wrote it. Press ⌥ (Option) and Space to bring the window back from any app."
          picture={<FinishPicture />}
        />
      </ol>

      <h2
        id="questions"
        className="type-h1 mt-20 scroll-mt-8 text-balance md:mt-28"
      >
        Questions
      </h2>
      <AnswerGroups groups={getAnswers(release)} />

      <ClosingDownload version={version} />
    </div>
  )
}
