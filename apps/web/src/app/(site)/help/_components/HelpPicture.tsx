import Image, { type StaticImageData } from 'next/image'

import { cn } from '@/lib/utils'

import type { PictureName } from '../_content/types'
import attentionDark from '../_pictures/attention-dark.webp'
import attentionLight from '../_pictures/attention-light.webp'
import categoriesDark from '../_pictures/categories-dark.webp'
import categoriesLight from '../_pictures/categories-light.webp'
import detailsDark from '../_pictures/details-dark.webp'
import detailsLight from '../_pictures/details-light.webp'
import finishedLineDark from '../_pictures/finished-line-dark.webp'
import finishedLineLight from '../_pictures/finished-line-light.webp'
import firstLineDark from '../_pictures/first-line-dark.webp'
import firstLineLight from '../_pictures/first-line-light.webp'
import notesDark from '../_pictures/notes-dark.webp'
import notesLight from '../_pictures/notes-light.webp'
import recoveryDark from '../_pictures/recovery-dark.webp'
import recoveryLight from '../_pictures/recovery-light.webp'
import settingsAccountDark from '../_pictures/settings-account-dark.webp'
import settingsAccountLight from '../_pictures/settings-account-light.webp'
import settingsAppearanceDark from '../_pictures/settings-appearance-dark.webp'
import settingsAppearanceLight from '../_pictures/settings-appearance-light.webp'
import settingsApplicationDark from '../_pictures/settings-application-dark.webp'
import settingsApplicationLight from '../_pictures/settings-application-light.webp'
import settingsDailyLinesDark from '../_pictures/settings-daily-lines-dark.webp'
import settingsDailyLinesLight from '../_pictures/settings-daily-lines-light.webp'
import settingsShortcutsDark from '../_pictures/settings-shortcuts-dark.webp'
import settingsShortcutsLight from '../_pictures/settings-shortcuts-light.webp'
import settingsUpdatesDark from '../_pictures/settings-updates-dark.webp'
import settingsUpdatesLight from '../_pictures/settings-updates-light.webp'

/** Each picture in both modes, with the words for people who cannot see it and the line below it. */
const PICTURES: Readonly<
  Record<
    PictureName,
    { light: StaticImageData; dark: StaticImageData; alt: string; says: string }
  >
> = {
  attention: {
    light: attentionLight,
    dark: attentionDark,
    alt: 'LiveEditor with the button Not saved at the top. Below it stand Retry and Copy writing.',
    says: 'Retry and Copy writing are in Details.',
  },
  categories: {
    light: categoriesLight,
    dark: categoriesDark,
    alt: 'The open category menu with General, Work, Reading and Garden, and below them Create category and Manage categories.',
    says: 'The menu opens from the name of the category.',
  },
  details: {
    light: detailsLight,
    dark: detailsDark,
    alt: 'Details with two finished lines. Each has its category, its time, and the buttons Undo and Change category.',
    says: 'Every finished line has its own Undo.',
  },
  'finished-line': {
    light: finishedLineLight,
    dark: finishedLineDark,
    alt: 'LiveEditor with three lines. The first one, Water the plants, is struck through. The window says Saved on this Mac.',
    says: 'The finished line stays where you wrote it.',
  },
  'first-line': {
    light: firstLineLight,
    dark: firstLineDark,
    alt: 'The LiveEditor window. The first line, Water the plants, is struck through and stands above two open lines. The window says Saved on this Mac.',
    says: 'The finished line stays where you wrote it.',
  },
  notes: {
    light: notesLight,
    dark: notesDark,
    alt: 'A note with a heading in bold, two bold words and one word marked as code.',
    says: 'Markdown stands out, and the text stays as you typed it.',
  },
  recovery: {
    light: recoveryLight,
    dark: recoveryDark,
    alt: 'The window says Your writing needs recovery, with the buttons Retry, Export files and Preview recovery copy.',
    says: 'Export files first, and then look at the copy.',
  },
  'settings-account': {
    light: settingsAccountLight,
    dark: settingsAccountDark,
    alt: 'Account in Settings with an email address, Up to date, and the buttons Open Dashboard and Sign out.',
    says: 'This Mac is connected.',
  },
  'settings-appearance': {
    light: settingsAppearanceLight,
    dark: settingsAppearanceDark,
    alt: 'Appearance in Settings with the modes Light, Dark and System, and cards for the palettes.',
    says: 'Each card shows the colors of a palette.',
  },
  'settings-application': {
    light: settingsApplicationLight,
    dark: settingsApplicationDark,
    alt: 'Application in Settings with the switches Hide App Icon, Show in Menu Bar, Start at Login and Chrome extension.',
    says: 'Settings opens with these switches.',
  },
  'settings-daily-lines': {
    light: settingsDailyLinesLight,
    dark: settingsDailyLinesDark,
    alt: 'Daily lines in Settings with two rows, the category General below them, and the button Save.',
    says: 'One line in each row.',
  },
  'settings-shortcuts': {
    light: settingsShortcutsLight,
    dark: settingsShortcutsDark,
    alt: 'Shortcuts and Sound in Settings. Toggle shortcut has the keys Option and Space, and the second one says Click to set.',
    says: 'Click a box, and press the keys.',
  },
  'settings-updates': {
    light: settingsUpdatesLight,
    dark: settingsUpdatesDark,
    alt: 'Updates in Settings with the version of CoreLive and the button Check for Updates.',
    says: 'The version you have, and the button that looks for a new one.',
  },
}

/** The pictures are twice as large as they are shown, so that they are sharp on a Mac. */
const PIXELS_PER_POINT = 2

/**
 * Shows a real window of CoreLive, in light or in dark like the page around it.
 *
 * Articles and the start page of the help use it. `pnpm help:pictures` makes the files.
 * @param name - Which picture.
 * @param isFirst - The picture is visible without scrolling, so it loads at once.
 * @example <HelpPicture name="details" />
 */
export function HelpPicture({
  name,
  isFirst = false,
}: {
  name: PictureName
  isFirst?: boolean
}) {
  const { light, dark, alt, says } = PICTURES[name]
  return (
    <figure style={{ maxWidth: light.width / PIXELS_PER_POINT }}>
      {[light, dark].map((picture) => (
        <Image
          key={picture.src}
          src={picture}
          alt={alt}
          width={picture.width / PIXELS_PER_POINT}
          height={picture.height / PIXELS_PER_POINT}
          loading={isFirst ? 'eager' : 'lazy'}
          className={cn(
            'h-auto w-full rounded-xl border shadow-sm',
            picture === light ? 'dark:hidden' : 'hidden dark:block',
          )}
        />
      ))}
      <figcaption className="type-small mt-3 text-pretty text-muted-foreground">
        {says}
      </figcaption>
    </figure>
  )
}
