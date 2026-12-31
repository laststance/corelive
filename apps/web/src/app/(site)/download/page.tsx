import { ArrowRight, FileArchive, Folder } from 'lucide-react'
import type { Metadata } from 'next'
import Image from 'next/image'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import appIcon from '../_components/app-icon.png'
import { DownloadButton } from '../_components/DownloadButton'
import { SITE_WIDTH_CLASS } from '../_components/siteWidth'

import {
  describeDownload,
  formatFileSize,
  formatReleaseDay,
} from './formatRelease'
import {
  ALL_RELEASES_URL,
  getLatestMacRelease,
  type MacRelease,
} from './latestMacRelease'

export const metadata: Metadata = {
  title: 'Download for Mac',
  description:
    'Download CoreLive for Macs with Apple silicon and macOS 13 or later. Free, with no account.',
  alternates: { canonical: '/download' },
}

const TEXT_LINK_CLASS =
  'rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring'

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
      <div
        aria-hidden="true"
        className="bg-muted/40 flex h-44 items-center justify-center rounded-xl border p-4"
      >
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

/** The downloaded file as it lies in the Downloads folder. */
function FilePicture({ release }: { release: MacRelease | null }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
      <FileArchive className="size-8 stroke-1 text-muted-foreground" />
      <div>
        <p className="type-data">
          CoreLive{release ? `-${release.version}` : ''}-arm64.dmg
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
    <div className="flex h-full w-full max-w-64 flex-col gap-2 rounded-xl border bg-background p-2.5 shadow-sm">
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
  const release = await getLatestMacRelease()
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'py-16 md:py-24')}>
      <h1 className="type-hero text-balance leading-[1.05] tracking-tight">
        CoreLive for Mac
      </h1>
      <p className="mt-4 max-w-[45ch] text-pretty text-lg text-muted-foreground">
        Free, with no account. When it opens, you can write your first line.
      </p>
      <div className="mt-8 min-h-24">
        <DownloadButton details={describeDownload(release)} />
      </div>

      <h2 className="type-h2 mt-16 md:mt-24">
        From the file to the first line
      </h2>
      <ol className="mt-6 grid gap-8 md:grid-cols-3 md:gap-6">
        <InstallStep
          title="1. Open the file"
          text="It is in your Downloads folder. A window with two icons opens."
          picture={<FilePicture release={release} />}
        />
        <InstallStep
          title="2. Drag CoreLive to Applications"
          text="Then open CoreLive there. macOS asks once whether you want to open an app from the internet. Press Open."
          picture={<DragPicture />}
        />
        <InstallStep
          title="3. Write a line and press ⌘ Enter"
          text="The window opens ready to write. The finished line stays where you wrote it."
          picture={<FirstLinePicture />}
        />
      </ol>

      <h2 className="type-h2 mt-16 md:mt-24">Before you install</h2>
      <dl className="mt-6 border-b">
        <Fact term="Which Mac it needs">
          A Mac with Apple silicon, which means an M1 or a later chip, and macOS
          13 or later. To look it up, choose About This Mac in the Apple menu.
          CoreLive does not run on a Mac with an Intel processor.
        </Fact>
        <Fact term="Where your writing is">
          On your Mac, in your Library folder. You can write without an account
          and without a connection.
        </Fact>
        <Fact term="How it is checked">
          Every version is signed, and Apple has checked it for harmful software
          (notarization).
        </Fact>
        <Fact term="Updates">
          CoreLive looks for a new version by itself and asks before it installs
          one.
        </Fact>
        <Fact term="This version">
          {release
            ? `${release.version}, released on ${formatReleaseDay(release.releasedAt)}. `
            : ''}
          <a href={ALL_RELEASES_URL} className={TEXT_LINK_CLASS}>
            All versions
          </a>
        </Fact>
      </dl>
    </div>
  )
}
