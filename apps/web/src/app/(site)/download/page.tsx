import { ArrowRight, FileArchive, Folder } from 'lucide-react'
import type { Metadata } from 'next'
import Image from 'next/image'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import appIcon from '../_components/app-icon.png'
import { DownloadButton } from '../_components/DownloadButton'
import { SITE_WIDTH_CLASS } from '../_components/siteWidth'
import { TEXT_LINK_CLASS } from '../_components/textLink'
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
      <div aria-hidden="true" className="flex items-center lg:h-40">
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
      <FileArchive className="size-8 shrink-0 stroke-1 text-muted-foreground" />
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

/** LiveEditor right after the first line was finished. */
function FirstLinePicture() {
  return (
    <div className="flex h-40 w-full max-w-80 flex-col gap-2 rounded-xl border bg-background p-2.5 shadow-sm">
      <p className="type-small px-1 font-medium">General</p>
      <p className="flex-1 rounded-lg border p-2.5">
        - [x]{' '}
        <span className="line-through decoration-muted-foreground decoration-1">
          Water the plants
        </span>
      </p>
      <p className="px-1 text-xs text-muted-foreground">Saved on this Mac</p>
    </div>
  )
}

/** One answer that a careful person looks for before opening an app from the internet. */
function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-t py-5 md:grid-cols-[16rem_1fr] md:gap-8">
      <dt className="type-body font-medium">{term}</dt>
      <dd className="type-body max-w-[65ch] text-pretty text-muted-foreground">
        {children}
      </dd>
    </div>
  )
}

/** Everything between the wish to try CoreLive and the first finished line. */
export default async function DownloadPage() {
  const release = await getReleaseForPage()
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'py-16 md:py-24')}>
      <h1 className="type-hero text-balance">CoreLive for Mac</h1>
      <p className="type-lead mt-4 max-w-[50ch] text-pretty text-muted-foreground">
        {CORELIVE_SENTENCE} It is free, and you need no account.
      </p>
      <div className="mt-8 min-h-24">
        <DownloadButton details={describeDownload(release)} />
      </div>

      <h2 className="type-h2 mt-16 md:mt-24">
        From the file to the first line
      </h2>
      <ol className="mt-6 grid gap-8 lg:grid-cols-3 lg:gap-6">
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
          text="The window opens ready to write. Hold ⌘ (Command) and press Enter. CoreLive marks the line as finished, and it stays where you wrote it."
          picture={<FirstLinePicture />}
        />
      </ol>

      <h2 className="type-h2 mt-16 md:mt-24">Good to know</h2>
      <dl className="mt-6 border-b">
        <Fact term="Which Mac it needs">
          A Mac with an M1 chip or later and macOS 13 or later. To look it up,
          choose About This Mac in the Apple menu. When a line there says Chip
          and Apple, CoreLive runs. When it says Processor and Intel, it does
          not.
        </Fact>
        <Fact term="Where your writing is">
          On your Mac. You can write without an account and without a
          connection. If you connect CoreLive Dashboard, your finished lines go
          to your account with their times, also the earlier ones, and so do the
          names and colors of your categories. The text of your notes and files
          stays on the Mac.
        </Fact>
        <Fact term="How it is checked">
          The app is signed, and Apple has checked it for harmful software. That
          check is called notarization.
        </Fact>
        <Fact term="Updates">
          CoreLive looks for a new version by itself and asks before it
          downloads one.
        </Fact>
        <Fact term="This version">
          {release
            ? `${release.version}, released on ${formatReleaseDay(release.releasedAt)}. `
            : 'The newest version could not be looked up just now. '}
          <a href={ALL_RELEASES_URL} className={TEXT_LINK_CLASS}>
            All versions
          </a>
        </Fact>
      </dl>
    </div>
  )
}
