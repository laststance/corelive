import Image, { type StaticImageData } from 'next/image'

import { cn } from '@/lib/utils'

import type { PictureName } from '../_content/types'
import attentionDark from '../_pictures/attention-dark.webp'
import attentionLight from '../_pictures/attention-light.webp'
import categoriesDark from '../_pictures/categories-dark.webp'
import categoriesLight from '../_pictures/categories-light.webp'
import chromeDark from '../_pictures/chrome-dark.webp'
import chromeLight from '../_pictures/chrome-light.webp'
import dashboardDark from '../_pictures/dashboard-dark.webp'
import dashboardLight from '../_pictures/dashboard-light.webp'
import detailsDark from '../_pictures/details-dark.webp'
import detailsLight from '../_pictures/details-light.webp'
import exportDark from '../_pictures/export-dark.webp'
import exportLight from '../_pictures/export-light.webp'
import fileDark from '../_pictures/file-dark.webp'
import fileLight from '../_pictures/file-light.webp'
import finishedLineDark from '../_pictures/finished-line-dark.webp'
import finishedLineLight from '../_pictures/finished-line-light.webp'
import firstLineDark from '../_pictures/first-line-dark.webp'
import firstLineLight from '../_pictures/first-line-light.webp'
import liveEditorDark from '../_pictures/live-editor-dark.webp'
import liveEditorLight from '../_pictures/live-editor-light.webp'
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
import settingsClearDark from '../_pictures/settings-clear-dark.webp'
import settingsClearLight from '../_pictures/settings-clear-light.webp'
import settingsDailyLinesDark from '../_pictures/settings-daily-lines-dark.webp'
import settingsDailyLinesLight from '../_pictures/settings-daily-lines-light.webp'
import settingsShortcutsDark from '../_pictures/settings-shortcuts-dark.webp'
import settingsShortcutsLight from '../_pictures/settings-shortcuts-light.webp'
import settingsSignOutDark from '../_pictures/settings-sign-out-dark.webp'
import settingsSignOutLight from '../_pictures/settings-sign-out-light.webp'
import settingsSoundDark from '../_pictures/settings-sound-dark.webp'
import settingsSoundLight from '../_pictures/settings-sound-light.webp'
import settingsUpdatesDark from '../_pictures/settings-updates-dark.webp'
import settingsUpdatesLight from '../_pictures/settings-updates-light.webp'
import settingsWindowDark from '../_pictures/settings-window-dark.webp'
import settingsWindowLight from '../_pictures/settings-window-light.webp'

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
  chrome: {
    light: chromeLight,
    dark: chromeDark,
    alt: 'The small window of the Chrome extension with the title of a page, its address, the category Garden and the button Add to finished.',
    says: 'The extension takes the title and the address of the page.',
  },
  dashboard: {
    light: dashboardLight,
    dark: dashboardDark,
    alt: 'CoreLive Dashboard. A heatmap shows a year of days in warm colors, and below it stand the last seven days.',
    says: 'The dashboard with a year of example lines.',
  },
  details: {
    light: detailsLight,
    dark: detailsDark,
    alt: 'Details with two finished lines. Each has its category, its time, and the buttons Undo and Change category.',
    says: 'Every finished line has its own Undo.',
  },
  export: {
    light: exportLight,
    dark: exportDark,
    alt: 'The end of Details with the button Export writing.',
    says: 'Export writing is the last button in Details.',
  },
  file: {
    light: fileLight,
    dark: fileDark,
    alt: 'A note with the text of a file. The line below says Saved on this Mac, and that Command and S writes Packing.md.',
    says: 'The line at the bottom says what is not in the file yet.',
  },
  'finished-line': {
    light: finishedLineLight,
    dark: finishedLineDark,
    alt: 'LiveEditor with three lines. The first one, Water the plants, is crossed out. The window says Saved on this Mac.',
    says: 'The finished line stays where you wrote it.',
  },
  'first-line': {
    light: firstLineLight,
    dark: firstLineDark,
    alt: 'LiveEditor with three lines. The first one, Water the plants, is crossed out and stands above two open lines. The window says Saved on this Mac.',
    says: 'The finished line stays where you wrote it.',
  },
  'live-editor': {
    light: liveEditorLight,
    dark: liveEditorDark,
    alt: 'LiveEditor with numbers on its parts. 1 Details, 2 the arrow, 3 Follow Spaces, 4 the cross, 5 the name of the category, 6 Opacity, 7 the note.',
    says: 'The numbers are the ones in the list below.',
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
    alt: 'Account in Settings asks whether to connect this Mac, with the buttons Connect this Mac and Not now.',
    says: 'CoreLive asks before it sends anything.',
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
  'settings-clear': {
    light: settingsClearLight,
    dark: settingsClearDark,
    alt: 'LiveEditor in Settings with the switch Clear finished lines, and below it the slider Clear delay.',
    says: 'Clear delay works when Clear finished lines is on.',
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
  'settings-sign-out': {
    light: settingsSignOutLight,
    dark: settingsSignOutDark,
    alt: 'Account in Settings asks Sign out? Your writing stays on this Mac. Below stand the buttons Sign out and Cancel.',
    says: 'CoreLive asks once more.',
  },
  'settings-sound': {
    light: settingsSoundLight,
    dark: settingsSoundDark,
    alt: 'Shortcuts and Sound in Settings with the switch Shortcut opening sound, the list Opening sound and the button Preview.',
    says: 'Preview plays the chosen sound.',
  },
  'settings-updates': {
    light: settingsUpdatesLight,
    dark: settingsUpdatesDark,
    alt: 'Updates in Settings with the version of CoreLive and the button Check for Updates.',
    says: 'The version you have, and the button that looks for a new one.',
  },
  'settings-window': {
    light: settingsWindowLight,
    dark: settingsWindowDark,
    alt: 'LiveEditor in Settings with the switches Keep on top and Hide when switching apps.',
    says: 'Two of the switches are here, in Settings.',
  },
}

/** The pictures are twice as large as they are shown, so that they are sharp on a Mac. */
const PIXELS_PER_POINT = 2

/** A window that is wider than this needs the whole width of the text, or nobody can read it. */
const WIDE_FROM = 600

/** Tells whether a picture needs the whole width. @example isWidePicture('dashboard') // => true */
export const isWidePicture = (name: PictureName): boolean =>
  PICTURES[name].light.width / PIXELS_PER_POINT > WIDE_FROM

/**
 * Shows a real window of CoreLive, in light or in dark like the page around it.
 *
 * Articles, reference pages and the start page of the help use it. `pnpm help:pictures` makes the
 * files, with the numbers of the steps on them. Only the picture in use is loaded, because a hidden
 * one with `lazy` waits until it is visible.
 * @param name - Which picture.
 * @example <HelpPicture name="details" />
 */
export function HelpPicture({ name }: { name: PictureName }) {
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
          loading="lazy"
          className={cn(
            'h-auto w-full rounded-xl border shadow-sm',
            // Without scripts the page has no `data-theme`, and the system decides.
            picture === light
              ? 'noscript:[@media(prefers-color-scheme:dark)]:hidden dark:hidden'
              : 'noscript:[@media(prefers-color-scheme:dark)]:block hidden dark:block',
          )}
        />
      ))}
      <figcaption className="type-small mt-3 text-pretty text-muted-foreground">
        {says}
      </figcaption>
    </figure>
  )
}
