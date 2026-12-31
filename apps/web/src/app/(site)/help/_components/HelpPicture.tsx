import type { StaticImageData } from 'next/image'

import { cn } from '@/lib/utils'

import { AppPicture } from '../../_components/AppPicture'
import { TEXT_LINK_CLASS } from '../../_components/textLink'
import type { PictureName } from '../_content/types'
import attentionDark from '../_pictures/attention-dark.webp'
import attentionLight from '../_pictures/attention-light.webp'
import categoriesDark from '../_pictures/categories-dark.webp'
import categoriesLight from '../_pictures/categories-light.webp'
import categoryFormDark from '../_pictures/category-form-dark.webp'
import categoryFormLight from '../_pictures/category-form-light.webp'
import chromeDark from '../_pictures/chrome-dark.webp'
import chromeLight from '../_pictures/chrome-light.webp'
import dashboardDark from '../_pictures/dashboard-dark.webp'
import dashboardLight from '../_pictures/dashboard-light.webp'
import dashboardPartsDark from '../_pictures/dashboard-parts-dark.webp'
import dashboardPartsLight from '../_pictures/dashboard-parts-light.webp'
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
import menuBarIconDark from '../_pictures/menu-bar-icon-dark.webp'
import menuBarIconLight from '../_pictures/menu-bar-icon-light.webp'
import notesDark from '../_pictures/notes-dark.webp'
import notesFormDark from '../_pictures/notes-form-dark.webp'
import notesFormLight from '../_pictures/notes-form-light.webp'
import notesLight from '../_pictures/notes-light.webp'
import recoveryDark from '../_pictures/recovery-dark.webp'
import recoveryLight from '../_pictures/recovery-light.webp'
import settingsAccountDark from '../_pictures/settings-account-dark.webp'
import settingsAccountLight from '../_pictures/settings-account-light.webp'
import settingsAgentsDark from '../_pictures/settings-agents-dark.webp'
import settingsAgentsLight from '../_pictures/settings-agents-light.webp'
import settingsAppearanceDark from '../_pictures/settings-appearance-dark.webp'
import settingsAppearanceLight from '../_pictures/settings-appearance-light.webp'
import settingsApplicationDark from '../_pictures/settings-application-dark.webp'
import settingsApplicationLight from '../_pictures/settings-application-light.webp'
import settingsChromeDark from '../_pictures/settings-chrome-dark.webp'
import settingsChromeLight from '../_pictures/settings-chrome-light.webp'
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
import twoFinishedLinesDark from '../_pictures/two-finished-lines-dark.webp'
import twoFinishedLinesLight from '../_pictures/two-finished-lines-light.webp'
import yearDark from '../_pictures/year-dark.webp'
import yearLight from '../_pictures/year-light.webp'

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
    says: 'The Details button says Not saved, and Retry is below it.',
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
    says: 'CoreLive Dashboard with a year of example lines.',
  },
  'dashboard-parts': {
    light: dashboardPartsLight,
    dark: dashboardPartsDark,
    alt: 'CoreLive Dashboard with numbers on its parts. 1 Your name, 2 the button beside the title, 3 the plus, 4 Manage categories, 5 Year in review, 6 a day of the heatmap, 7 the choice of 7 or 30 days.',
    says: 'The numbers are the ones in the list below.',
  },
  'notes-form': {
    light: notesFormLight,
    dark: notesFormDark,
    alt: 'The form for a new category with the name Ideas, a color, and the switch For notes, which is on.',
    says: 'For notes is in the form of each category.',
  },
  'settings-chrome': {
    light: settingsChromeLight,
    dark: settingsChromeDark,
    alt: 'Application in Settings with the switch Chrome extension, which is on, and below it the button Show Extension Folder.',
    says: 'The button appears when the switch is on.',
  },
  'category-form': {
    light: categoryFormLight,
    dark: categoryFormDark,
    alt: 'The form of the category Recipes in the category menu, with its name, its color, the switch For notes, which is on, and the button Save.',
    says: 'For notes is on, so nothing is finished in this category.',
  },
  'menu-bar-icon': {
    light: menuBarIconLight,
    dark: menuBarIconDark,
    alt: 'The icon of CoreLive: a small notepad with a check mark.',
    says: 'The CoreLive icon, larger than in the menu bar.',
  },
  'two-finished-lines': {
    light: twoFinishedLinesLight,
    dark: twoFinishedLinesDark,
    alt: 'Details with finished lines. Each has its category, its time, and the buttons Undo and Change category.',
    says: 'Undo and Change category are below each line in Details.',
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
    alt: 'LiveEditor with numbers on its parts. 1 Details, 2 Your year, 3 the arrow, 4 Follow Spaces, 5 the cross, 6 the name of the category, 7 Opacity, 8 the note.',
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
    says: 'Retry changes nothing. Export files before you use a copy.',
  },
  'settings-account': {
    light: settingsAccountLight,
    dark: settingsAccountDark,
    alt: 'Account in Settings asks whether to connect this Mac, with the buttons Connect this Mac and Not now.',
    says: 'CoreLive asks before it sends anything.',
  },
  'settings-agents': {
    light: settingsAgentsLight,
    dark: settingsAgentsDark,
    alt: 'AI agents in Settings. Claude Code says Connected and has the button Disconnect. Codex says Not connected and has the button Connect. The others say Not installed and have the link Install page.',
    says: 'Each agent has its state and its own button.',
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
  year: {
    light: yearLight,
    dark: yearDark,
    alt: 'Your year in LiveEditor: a cell for each of the last 365 days in warm colors, and below them the lines of today with their time and category.',
    says: 'Your year with example lines. The open day stands below the cells.',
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
    <figure
      // A small picture leaves its line below it some room.
      style={{ maxWidth: Math.max(240, light.width / PIXELS_PER_POINT) }}
    >
      <AppPicture
        light={light}
        dark={dark}
        alt={alt}
        isFramed={name === 'menu-bar-icon'}
        width={light.width / PIXELS_PER_POINT}
        height={light.height / PIXELS_PER_POINT}
      />
      <figcaption className="type-small mt-3 text-pretty text-muted-foreground">
        {says}
        {isWidePicture(name) && (
          <>
            {' '}
            {/* On a phone the letters in it are too small to read. */}
            <a
              href={light.src}
              className={cn(TEXT_LINK_CLASS, 'dark:hidden md:hidden')}
            >
              Open it in full size
            </a>
            <a
              href={dark.src}
              className={cn(TEXT_LINK_CLASS, 'hidden dark:max-md:inline')}
            >
              Open it in full size
            </a>
          </>
        )}
      </figcaption>
    </figure>
  )
}
