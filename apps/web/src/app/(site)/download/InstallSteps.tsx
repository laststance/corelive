'use client'

import { FinishedCheck } from '@corelive/live-editor/finished-line-checks'
import { HardDrive } from 'lucide-react'
import Image from 'next/image'
import type { ReactNode } from 'react'

import appIcon from '../_components/app-icon.png'
import { Key } from '../_components/Key'

import { formatFileSize } from './formatRelease'
import type { MacRelease } from './latestMacRelease'
import { useIsSafari } from './useIsSafari'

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
        <p className="type-data truncate">{release?.dmg.name ?? 'CoreLive'}</p>
        <p className="type-small text-muted-foreground">
          {release ? formatFileSize(release.dmg.size) : 'Disk image'}
        </p>
      </div>
    </div>
  )
}

/** The question that Safari asks, with the button to press. */
function AllowPicture() {
  return (
    <div className="flex w-full max-w-80 flex-col gap-3 rounded-lg border px-4 py-3">
      <p className="type-small font-medium">
        Do you want to allow downloads on “corelive.app”?
      </p>
      <p className="type-small flex justify-end gap-4">
        <span className="text-muted-foreground">Cancel</span>
        <span className="font-semibold">Allow</span>
      </p>
    </div>
  )
}

/** The app as it stands in the window of the disk image, or in Downloads. */
function AppIconPicture() {
  return (
    <div className="text-center">
      <Image
        src={appIcon}
        alt=""
        width={60}
        height={60}
        className="mx-auto mb-1.5"
      />
      <p className="type-small">CoreLive</p>
    </div>
  )
}

/** A finished line, and the two keys that finish it. */
function FinishPicture() {
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-2xl">
        <FinishedCheck>{'- [x] '}</FinishedCheck>
        <s className="decoration-muted-foreground decoration-2">Call Ada</s>
      </p>
      <p className="flex gap-1.5">
        <Key sign="⌘">command</Key>
        <Key>return</Key>
      </p>
    </div>
  )
}

/**
 * What a new person does between the download and the first line, in the words of their browser.
 *
 * The server and a browser without scripts show the steps for the disk image, which is the file that
 * an unknown browser gets.
 * @param release - The newest release, or null when it is unknown.
 * @example <InstallSteps release={release} />
 */
export function InstallSteps({ release }: { release: MacRelease | null }) {
  const isInSafari = useIsSafari()
  const macQuestion =
    'When macOS asks whether you want to open an app from the internet, press Open.'
  return (
    <ol className="mt-10 grid gap-8 lg:grid-cols-3 lg:gap-6">
      {isInSafari ? (
        <InstallStep
          title="1. Allow the download"
          text="Safari asks once. It puts CoreLive into the Downloads folder."
          picture={<AllowPicture />}
        />
      ) : (
        <InstallStep
          title="1. Open the file"
          text="Click it in the list of downloads. A window with CoreLive opens."
          picture={<FilePicture release={release} />}
        />
      )}
      <InstallStep
        title="2. Open CoreLive"
        text={
          isInSafari
            ? `Click Downloads in the Dock, and then CoreLive. ${macQuestion}`
            : `Click CoreLive twice in that window. ${macQuestion}`
        }
        picture={<AppIconPicture />}
      />
      <InstallStep
        title={`3. Write a line and press ⌘${NO_BREAK_SPACE}Enter`}
        text="Hold ⌘ (Command) and press Return, the Enter key of a Mac. The line is finished and stays where you wrote it. CoreLive then offers to move to your Applications folder."
        picture={<FinishPicture />}
      />
    </ol>
  )
}
