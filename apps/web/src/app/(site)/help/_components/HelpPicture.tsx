import type { StaticImageData } from 'next/image'

import { AppPicture } from '../../_components/AppPicture'
import type { PictureName } from '../_content/types'
import aboutThisMacDark from '../_pictures/about-this-mac-dark.webp'
import aboutThisMacLight from '../_pictures/about-this-mac-light.webp'
import attentionDark from '../_pictures/attention-dark.webp'
import attentionLight from '../_pictures/attention-light.webp'
import categoriesDark from '../_pictures/categories-dark.webp'
import categoriesLight from '../_pictures/categories-light.webp'
import categoryFormDark from '../_pictures/category-form-dark.webp'
import categoryFormLight from '../_pictures/category-form-light.webp'
import chromeDark from '../_pictures/chrome-dark.webp'
import chromeExtensionsDark from '../_pictures/chrome-extensions-dark.webp'
import chromeExtensionsLight from '../_pictures/chrome-extensions-light.webp'
import chromeLight from '../_pictures/chrome-light.webp'
import dashboardDark from '../_pictures/dashboard-dark.webp'
import dashboardLight from '../_pictures/dashboard-light.webp'
import dashboardPartsDark from '../_pictures/dashboard-parts-dark.webp'
import dashboardPartsLight from '../_pictures/dashboard-parts-light.webp'
import deleteAccountDark from '../_pictures/delete-account-dark.webp'
import deleteAccountLight from '../_pictures/delete-account-light.webp'
import detailsDark from '../_pictures/details-dark.webp'
import detailsLight from '../_pictures/details-light.webp'
import expDark from '../_pictures/exp-dark.webp'
import expLight from '../_pictures/exp-light.webp'
import exportDark from '../_pictures/export-dark.webp'
import exportLight from '../_pictures/export-light.webp'
import fileDark from '../_pictures/file-dark.webp'
import fileLight from '../_pictures/file-light.webp'
import finishedLineDark from '../_pictures/finished-line-dark.webp'
import finishedLineLight from '../_pictures/finished-line-light.webp'
import firstLineDark from '../_pictures/first-line-dark.webp'
import firstLineLight from '../_pictures/first-line-light.webp'
import folderDark from '../_pictures/folder-dark.webp'
import folderInsideDark from '../_pictures/folder-inside-dark.webp'
import folderInsideLight from '../_pictures/folder-inside-light.webp'
import folderLight from '../_pictures/folder-light.webp'
import folderNewMacDark from '../_pictures/folder-new-mac-dark.webp'
import folderNewMacLight from '../_pictures/folder-new-mac-light.webp'
import folderOfAppsDark from '../_pictures/folder-of-apps-dark.webp'
import folderOfAppsLight from '../_pictures/folder-of-apps-light.webp'
import folderOlderNotesDark from '../_pictures/folder-older-notes-dark.webp'
import folderOlderNotesLight from '../_pictures/folder-older-notes-light.webp'
import liveEditorDark from '../_pictures/live-editor-dark.webp'
import liveEditorLight from '../_pictures/live-editor-light.webp'
import macosQuestionDark from '../_pictures/macos-question-dark.webp'
import macosQuestionLight from '../_pictures/macos-question-light.webp'
import menuBarIconDark from '../_pictures/menu-bar-icon-dark.webp'
import menuBarIconLight from '../_pictures/menu-bar-icon-light.webp'
import moveToApplicationsDark from '../_pictures/move-to-applications-dark.webp'
import moveToApplicationsLight from '../_pictures/move-to-applications-light.webp'
import newCategoryDark from '../_pictures/new-category-dark.webp'
import newCategoryLight from '../_pictures/new-category-light.webp'
import notesDark from '../_pictures/notes-dark.webp'
import notesFormDark from '../_pictures/notes-form-dark.webp'
import notesFormLight from '../_pictures/notes-form-light.webp'
import notesLight from '../_pictures/notes-light.webp'
import recoveryCopiesDark from '../_pictures/recovery-copies-dark.webp'
import recoveryCopiesLight from '../_pictures/recovery-copies-light.webp'
import recoveryDark from '../_pictures/recovery-dark.webp'
import recoveryLight from '../_pictures/recovery-light.webp'
import safariQuestionDark from '../_pictures/safari-question-dark.webp'
import safariQuestionLight from '../_pictures/safari-question-light.webp'
import searchLinesDark from '../_pictures/search-lines-dark.webp'
import searchLinesLight from '../_pictures/search-lines-light.webp'
import settingsAccountDark from '../_pictures/settings-account-dark.webp'
import settingsAccountLight from '../_pictures/settings-account-light.webp'
import settingsAgentStatesDark from '../_pictures/settings-agent-states-dark.webp'
import settingsAgentStatesLight from '../_pictures/settings-agent-states-light.webp'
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
import settingsSyncDetailsDark from '../_pictures/settings-sync-details-dark.webp'
import settingsSyncDetailsLight from '../_pictures/settings-sync-details-light.webp'
import settingsTextDark from '../_pictures/settings-text-dark.webp'
import settingsTextLight from '../_pictures/settings-text-light.webp'
import settingsUpdatesDark from '../_pictures/settings-updates-dark.webp'
import settingsUpdatesLight from '../_pictures/settings-updates-light.webp'
import settingsWindowDark from '../_pictures/settings-window-dark.webp'
import settingsWindowLight from '../_pictures/settings-window-light.webp'
import signInWindowDark from '../_pictures/sign-in-window-dark.webp'
import signInWindowLight from '../_pictures/sign-in-window-light.webp'
import twoFinishedLinesDark from '../_pictures/two-finished-lines-dark.webp'
import twoFinishedLinesLight from '../_pictures/two-finished-lines-light.webp'
import windowOptionsDark from '../_pictures/window-options-dark.webp'
import windowOptionsLight from '../_pictures/window-options-light.webp'
import yearDark from '../_pictures/year-dark.webp'
import yearLight from '../_pictures/year-light.webp'

import { FullSizePicture } from './FullSizePicture'
import { linkClassFor } from './roomForPicture'

/** Each picture in both modes, with the words for people who cannot see it and the line below it. */
const PICTURES: Readonly<
  Record<
    PictureName,
    { light: StaticImageData; dark: StaticImageData; alt: string; says: string }
  >
> = {
  'chrome-extensions': {
    light: chromeExtensionsLight,
    dark: chromeExtensionsDark,
    alt: 'The page Extensions of Chrome. Developer mode at the top right is on, and CoreLive is in the list below.',
    says: 'The page of Chrome, with CoreLive in the list.',
  },
  folder: {
    light: folderLight,
    dark: folderDark,
    alt: 'A drawing of the folder CoreLive in Finder. The folder offline is in it, among others.',
    says: 'A drawing. Your folder has more things in it.',
  },
  'folder-new-mac': {
    light: folderNewMacLight,
    dark: folderNewMacDark,
    alt: 'A drawing of the folder CoreLive in Finder, with the folder notes of this Mac and the folder offline.',
    says: 'A drawing. Both folders are there now.',
  },
  'folder-older-notes': {
    light: folderOlderNotesLight,
    dark: folderOlderNotesDark,
    alt: 'A drawing of the folder CoreLive in Finder, with the folder newest notes and the folder offline.',
    says: 'A drawing. CoreLive opens only the folder offline.',
  },
  'macos-question': {
    light: macosQuestionLight,
    dark: macosQuestionDark,
    alt: 'A drawing of the question of macOS, whether you want to open CoreLive, with the buttons Cancel and Open.',
    says: 'A drawing. macOS asks this once.',
  },
  'new-category': {
    light: newCategoryLight,
    dark: newCategoryDark,
    alt: 'The form for a new category with the name Garden, a color, the box For notes, and the button Create.',
    says: 'The form for a new category.',
  },
  'safari-question': {
    light: safariQuestionLight,
    dark: safariQuestionDark,
    alt: 'A drawing of the question of Safari, whether to allow downloads on corelive.app, with the buttons Cancel and Allow.',
    says: 'A drawing. Safari asks this once.',
  },
  exp: {
    light: expLight,
    dark: expDark,
    alt: 'EXP+ with a circle for each category, such as Work, Home and Study. Each has the number of its finished lines, a stronger color for more of them, and what today added, such as +1 today.',
    says: 'EXP+ with example lines. The colors are explained below the circles.',
  },
  'about-this-mac': {
    light: aboutThisMacLight,
    dark: aboutThisMacDark,
    alt: 'A drawing of the window About This Mac. Next to Chip stands Apple M3, and next to macOS stands Sequoia 15.5.',
    says: 'A drawing. CoreLive runs on this Mac.',
  },
  'delete-account': {
    light: deleteAccountLight,
    dark: deleteAccountDark,
    alt: 'Account in the Settings of CoreLive Dashboard, with the buttons Download as text and Delete account.',
    says: 'Both buttons are in Account.',
  },
  'folder-inside': {
    light: folderInsideLight,
    dark: folderInsideDark,
    alt: 'A drawing of the folder offline in Finder, with the folders registry and workspaces.',
    says: 'A drawing. Your notes are in workspaces.',
  },
  'folder-of-apps': {
    light: folderOfAppsLight,
    dark: folderOfAppsDark,
    alt: 'A drawing of the folder Application Support in Finder. The folder CoreLive is one of many in it.',
    says: 'A drawing. Other apps have folders here too.',
  },
  'settings-sync-details': {
    light: settingsSyncDetailsLight,
    dark: settingsSyncDetailsDark,
    alt: 'Sync details in Settings. Below Needs a look stands a category with another color on this Mac than on CoreLive Dashboard, and one with another name, each with two buttons.',
    says: 'Each row says what happened.',
  },
  'sign-in-window': {
    light: signInWindowLight,
    dark: signInWindowDark,
    alt: 'The sign-in window of CoreLive with the button Continue in your browser.',
    says: 'The sign-in window of CoreLive.',
  },
  attention: {
    light: attentionLight,
    dark: attentionDark,
    alt: 'LiveEditor with the button Not saved at the top. Details is open. It says that the writing is not saved on this Mac, with the buttons Retry, Copy writing and Copy unsaved categories.',
    says: 'The button at the top says Not saved, and Retry is below it.',
  },
  categories: {
    light: categoriesLight,
    dark: categoriesDark,
    alt: 'The open category menu with General, Work, Reading and Garden, and below them New category and Manage categories.',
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
    alt: 'CoreLive Dashboard. Today and its lines come first, and below them a year of days in warm colors.',
    says: 'CoreLive Dashboard with a year of example lines.',
  },
  'dashboard-parts': {
    light: dashboardPartsLight,
    dark: dashboardPartsDark,
    alt: 'CoreLive Dashboard with numbers on its parts. 1 Your name, 2 Manage categories, 3 Search, 4 a day in Activity.',
    says: 'The numbers are the ones in the list below.',
  },
  'notes-form': {
    light: notesFormLight,
    dark: notesFormDark,
    alt: 'The form for a new category with the name Ideas, a color, and the box For notes, which is checked.',
    says: 'For notes is in the form of each category.',
  },
  'settings-chrome': {
    light: settingsChromeLight,
    dark: settingsChromeDark,
    alt: 'Connections in Settings, at Chrome. How to add it to Chrome is open and shows the first step, with the button Show extension folder. The switch Chrome extension is above it.',
    says: 'The steps are also in Settings.',
  },
  'category-form': {
    light: categoryFormLight,
    dark: categoryFormDark,
    alt: 'The form of the category Recipes in the category menu, with its name, its color, the box For notes, which is checked, and the button Save.',
    says: 'For notes is on, so no line is finished in this category.',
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
    alt: 'Details with two finished lines. Each has its time, its category, and the buttons Undo and Change category.',
    says: 'Undo and Change category are beside each line in Details.',
  },
  'move-to-applications': {
    light: moveToApplicationsLight,
    dark: moveToApplicationsDark,
    alt: 'LiveEditor after the first finished line. Below the note, it says that CoreLive is not in the Applications folder yet, with the button Move to Applications.',
    says: 'The button comes after your first finished line.',
  },
  details: {
    light: detailsLight,
    dark: detailsDark,
    alt: 'Details with two finished lines under Today. Each has its time, its category and the button Undo.',
    says: 'Every finished line has its own Undo.',
  },
  export: {
    light: exportLight,
    dark: exportDark,
    alt: 'The top of Details with the button Export writing.',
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
    alt: 'LiveEditor with two lines. The first one, Call the dentist, has a check mark and is crossed out. The second one, Water the plants, is open, and Finish the line is below the note.',
    says: 'One line is finished, and the next one is open.',
  },
  'first-line': {
    light: firstLineLight,
    dark: firstLineDark,
    alt: 'LiveEditor with two lines. The first one, Water the plants, has a check mark and is crossed out. Call the dentist below it is open, and Finish the line is below the note.',
    says: 'The finished line stays where you wrote it.',
  },
  'live-editor': {
    light: liveEditorLight,
    dark: liveEditorDark,
    alt: 'LiveEditor with numbers on its parts. 1 the name of the category, 2 Details, 3 Your year, 4 the three dots, 5 the cross, 6 the note, 7 Finish the line.',
    says: 'The numbers are the ones in the list below.',
  },
  notes: {
    light: notesLight,
    dark: notesDark,
    alt: 'A note with a heading, two words in bold, and a link that is underlined.',
    says: 'Markdown stands out, and the text stays as you typed it.',
  },
  recovery: {
    light: recoveryLight,
    dark: recoveryDark,
    alt: 'The window says Your writing needs recovery, with the buttons Preview recovery copy, Retry, Export files, Show old files and Help.',
    says: 'Export files before you use a copy.',
  },
  'recovery-copies': {
    light: recoveryCopiesLight,
    dark: recoveryCopiesDark,
    alt: 'Details with the title Recovery copies. Below it is a text that a file replaced, with the buttons Copy this text and Restore writing.',
    says: 'Recovery copies are only there when CoreLive kept one.',
  },
  'settings-agent-states': {
    light: settingsAgentStatesLight,
    dark: settingsAgentStatesDark,
    alt: 'Connections in Settings. Below the name of each agent stands a state: Connected, Connected to another copy of CoreLive, CoreLive cannot read a file, Not installed, and Not connected.',
    says: 'The state stands below the name of each agent.',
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
    alt: 'Connections in Settings. Claude Code says Connected and has the button Disconnect. Codex says Not connected and has the button Connect. The others say Not installed and have the link Install page.',
    says: 'Each agent has its state and its own button.',
  },
  'settings-appearance': {
    light: settingsAppearanceLight,
    dark: settingsAppearanceDark,
    alt: 'Appearance in Settings with the modes Light, Dark and System, and the list of the palettes.',
    says: 'Each palette shows its colors before its name.',
  },
  'settings-application': {
    light: settingsApplicationLight,
    dark: settingsApplicationDark,
    alt: 'General in Settings with the switches Show in Dock, Show in menu bar and Start at login.',
    says: 'The sections of Settings are on the left.',
  },
  'settings-clear': {
    light: settingsClearLight,
    dark: settingsClearDark,
    alt: 'LiveEditor in Settings with the switch Clear finished lines, which is on, and the sliders Clear delay and Show Undo for.',
    says: 'Clear delay works when Clear finished lines is on.',
  },
  'settings-daily-lines': {
    light: settingsDailyLinesLight,
    dark: settingsDailyLinesDark,
    alt: 'Daily lines in Settings with two rows, the category General below them, and the buttons Save and Cancel.',
    says: 'One line in each row.',
  },
  'settings-shortcuts': {
    light: settingsShortcutsLight,
    dark: settingsShortcutsDark,
    alt: 'Shortcuts and sound in Settings. Shortcut has the keys option and space, and Second shortcut says Click to set.',
    says: 'Click a button, and press the keys.',
  },
  'settings-sign-out': {
    light: settingsSignOutLight,
    dark: settingsSignOutDark,
    alt: 'Account in Settings asks Sign out? Your writing stays on this Mac. Below are the buttons Sign out and Cancel.',
    says: 'CoreLive asks once more.',
  },
  'settings-sound': {
    light: settingsSoundLight,
    dark: settingsSoundDark,
    alt: 'Shortcuts and sound in Settings with the switch Sound when LiveEditor opens, the list Which sound and the button Preview.',
    says: 'Preview plays the chosen sound.',
  },
  'settings-updates': {
    light: settingsUpdatesLight,
    dark: settingsUpdatesDark,
    alt: 'General in Settings with the version of CoreLive and the button Check for updates.',
    says: 'The version you have, and the button that looks for a new one.',
  },
  'search-lines': {
    light: searchLinesLight,
    dark: searchLinesDark,
    alt: 'Details with the word plants in the field Search finished lines, and below it only the lines with this word.',
    says: 'Details shows only the lines with your word.',
  },
  'settings-text': {
    light: settingsTextLight,
    dark: settingsTextDark,
    alt: 'Appearance in Settings with the choices for Font, the slider Font size and the dots for Text color.',
    says: 'The font, the size and the color of your writing.',
  },
  'window-options': {
    light: windowOptionsLight,
    dark: windowOptionsDark,
    alt: 'The menu of the three dots is open in LiveEditor. It has the switch Show on all desktops, the slider Window opacity, a list of keys, Settings and Help.',
    says: 'The menu opens from the three dots at the top right.',
  },
  'settings-window': {
    light: settingsWindowLight,
    dark: settingsWindowDark,
    alt: 'LiveEditor in Settings with the switches Show on all desktops, Keep on top and Hide when switching apps.',
    says: 'All switches for the window are here, too.',
  },
  year: {
    light: yearLight,
    dark: yearDark,
    alt: 'Your year in LiveEditor: a cell for each of the last 365 days in warm colors, and below them the lines of today with their time and category.',
    says: 'Your year with example lines. The open day is below the cells.',
  },
}

/** The pictures are twice as large as they are shown, so that they are sharp on a Mac. */
const PIXELS_PER_POINT = 2

/** A window that is wider than this needs the whole width of the text, or nobody can read it. */
const WIDE_FROM = 600

/**
 * Tells whether a picture needs the whole width. The text in the Settings window is small, so those
 * pictures always do.
 * @example isWidePicture('dashboard') // => true
 */
export const isWidePicture = (name: PictureName): boolean =>
  name.startsWith('settings-') ||
  PICTURES[name].light.width / PIXELS_PER_POINT > WIDE_FROM

/**
 * Shows a real window of CoreLive, in light or in dark like the page around it.
 *
 * Articles, reference pages and the start page of the help use it. `pnpm help:pictures` makes the
 * files, with the numbers of the steps on them. Only the picture in use is loaded, because a hidden
 * one with `lazy` waits until it is visible.
 * @param name - Which picture.
 * @param isInFirstView - On a wide screen people see it before they scroll, so the browser fetches it with a high priority.
 * @example <HelpPicture name="details" />
 */
export function HelpPicture({
  name,
  isInFirstView,
}: {
  name: PictureName
  isInFirstView?: boolean
}) {
  const { light, dark, alt, says } = PICTURES[name]
  const width = light.width / PIXELS_PER_POINT
  const height = light.height / PIXELS_PER_POINT
  const linkClass = linkClassFor(width)
  return (
    <div className="@container">
      {/* A small picture leaves its line below it some room. */}
      <figure style={{ maxWidth: Math.max(240, width) }}>
        <AppPicture
          light={light}
          dark={dark}
          alt={alt}
          frame={name === 'menu-bar-icon' ? 'line' : 'none'}
          isInFirstView={isInFirstView}
          width={width}
          height={height}
        />
        <figcaption className="mt-3 type-small text-pretty text-muted-foreground">
          {says}
          {linkClass !== null && (
            <span className={linkClass}>
              {' '}
              <FullSizePicture
                {...{ light, dark, alt, width, height }}
                title={says}
              />
            </span>
          )}
        </figcaption>
      </figure>
    </div>
  )
}
