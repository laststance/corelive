import { CATEGORY_COLORS } from '@corelive/desktop-contract/category'
import { LIVE_EDITOR_OPACITY_MIN } from '@corelive/desktop-contract/live-editor-constants'

import type { ReferencePage } from '../types'

import { capitalized } from './capitalized'

/** Every button, field and menu in the LiveEditor window, with Details. */
export const LIVE_EDITOR: ReferencePage = {
  slug: 'live-editor',
  title: 'LiveEditor',
  picture: 'live-editor',
  text: 'LiveEditor is the window you write in. Some of these buttons appear only when they are needed.',
  unit: ['button or field', 'buttons and fields'],
  groups: [
    {
      title: 'Around your writing',
      entries: [
        {
          name: 'The name of the category',
          mark: 1,
          covers: ['Writing category'],
          text: 'Opens the menu with your categories. Every category has its own note.',
        },
        {
          name: 'Details',
          mark: 2,
          text: 'Opens the list of your finished lines. [[⌘D]] does the same. It has a sign when something needs you, and it says **Not saved** when your writing could not be saved.',
          also: ['Not saved', 'Saving'],
        },
        {
          name: 'Your year',
          mark: 3,
          text: 'Shows each of the last 365 days with the lines you finished on this Mac. [[⌘Y]] does the same. In a narrow window, the button is a small calendar.',
        },
        {
          name: '⋯',
          mark: 4,
          covers: ['Options and help'],
          words:
            'menu more dots window options help spaces opacity transparent',
          text: 'Opens a small menu for the window, with the most important keys. **Help ▸ Keyboard Shortcuts** has the same ones, and all others.',
        },
        {
          name: '✕',
          mark: 5,
          covers: ['Close LiveEditor'],
          text: 'Hides LiveEditor. Your writing is saved first, and CoreLive keeps running.',
        },
        {
          name: 'The note',
          mark: 6,
          covers: ['Write one thing'],
          text: 'The place for your writing. [[⌘ Enter]] finishes the line you are in, or all lines that you selected.',
        },
        {
          name: 'Finish the line',
          mark: 7,
          text: 'Does the same as [[⌘ Enter]]. It is below the note while you are in an open line.',
          words: 'complete done',
        },
        {
          name: 'Undo',
          text: 'Takes the finish away, and the line is open again. It is below the note while you are in a finished line, with the time when you finished it. A click on the check mark brings you there. In **Details** and in **Your year**, it is beside every line. There is no time limit.',
        },
        {
          name: 'Finish again',
          text: 'Takes the place of **Undo** in the row of a line that you opened in **Details** or **Your year**. The line is finished again, with its old time. In the note, [[⇧⌘Z]] does the same.',
          words: 'redo',
        },
        {
          name: 'It is in Your year, under today',
          covers: ['Your year'],
          text: 'Stands below the note after your first finished line. **Your year** in it is a link that opens it.',
        },
        {
          name: 'Move to Applications',
          text: 'Appears below the note after your first finished line, when CoreLive is not in the Applications folder. CoreLive moves there, and opens again with the same text.',
          words: 'install dmg downloads folder',
        },
        {
          name: 'Download',
          text: 'Appears below the note when there is a new version of CoreLive and you have not typed for a moment. Nothing is downloaded before you click it.',
          words: 'update upgrade version',
        },
        {
          name: 'Restart',
          text: 'Appears below the note when the new version is ready. It saves your writing, and CoreLive opens again with the same text.',
          words: 'update upgrade version',
        },
        {
          name: 'Dismiss update message',
          text: 'The × beside **Download** and **Restart**. It puts the line away. The line comes again with its next news, or when CoreLive opens the next time.',
        },
        {
          name: 'Keep line',
          text: 'Does the same as [[⌘ Enter]]. CoreLive shows it only on a touch screen.',
        },
        {
          name: 'Back to note',
          text: 'Closes **Details** or **Your year**. It stands at the top left, where the note has its category.',
          words: 'close',
        },
      ],
    },
    {
      title: 'The ⋯ menu',
      text: 'It opens from the three dots at the top right.',
      entries: [
        {
          name: 'Show on all desktops',
          text: 'Shows LiveEditor on every desktop of your Mac. It is the same switch as in Settings.',
          starts: 'Off',
        },
        {
          name: 'Window opacity',
          text: `How solid the window is, from ${LIVE_EDITOR_OPACITY_MIN * 100}% to 100%. It is the same slider as in Settings.`,
          starts: '100%',
        },
        {
          name: 'Settings…',
          text: 'Opens Settings. [[⌘,]] does the same.',
        },
        { name: 'Help', text: 'Opens this help in your browser.' },
      ],
    },
    {
      title: 'Your year',
      text: 'It opens over the note, from the button **Your year** or with [[⌘Y]].',
      entries: [
        {
          name: 'A day',
          covers: [],
          text: 'Shows the lines of that day below. Point at it to see how many there are.',
          fromData: [
            'YearGrid.tsx: CALENDAR_DAY_FORMATS[style].format(new Date(`${isoDate}T00:00:00Z`))',
          ],
        },
        { name: 'Today', text: 'Goes back to today.' },
        {
          name: 'The calendar',
          covers: ['Choose a day'],
          text: 'Opens any day of the year.',
        },
        {
          name: 'The arrow to the left',
          covers: ['Previous day'],
          text: 'Opens the day before.',
        },
        {
          name: 'The arrow to the right',
          covers: ['Next day'],
          text: 'Opens the day after.',
        },
        {
          name: 'Show more',
          text: 'Shows the other lines of a day with many lines.',
        },
        {
          name: 'Write a line',
          text: 'Goes to the note. It appears while the year has no finished line.',
        },
        {
          name: 'Try again',
          text: 'Appears when lines could not be read. It reads them again.',
        },
      ],
    },
    {
      title: 'The category menu',
      text: 'It opens from the name of the category at the top left.',
      entries: [
        {
          name: 'Search categories',
          text: 'Finds a category by its name. The arrow keys and [[Enter]] choose one.',
        },
        {
          name: 'A category in the list',
          covers: [],
          text: 'Shows the note of that category.',
          fromData: [
            'CategoryList.tsx: paths.get(category.id)',
            'SharedCategoryPicker.tsx: hierarchy.paths.get(category.id)',
          ],
        },
        { name: 'New category…', text: 'Opens an empty form.' },
        {
          name: 'Manage categories…',
          text: 'Lists all categories. Click one to change or delete it.',
        },
        { name: 'Back', text: 'Goes back to the menu.' },
      ],
    },
    {
      title: 'The form of a category',
      entries: [
        {
          name: 'Name',
          text: 'The name of the category, up to 30 characters. General keeps its name.',
        },
        {
          name: 'Color',
          text: 'The color of the dot before the name.',
          choices: CATEGORY_COLORS.map(capitalized),
        },
        {
          name: 'Inside',
          text: 'Puts the category inside another one. There are two levels.',
          choices: ['Top level'],
          starts: 'Top level',
          isOnlyPrompt: true,
          fromData: ['CategoryManagementPanel.tsx: category.name'],
        },
        {
          name: 'For notes',
          text: 'Makes this a place for notes, where no line is finished.',
          starts: 'Off',
        },
        { name: 'Create', text: 'Makes the category.' },
        { name: 'Save', text: 'Saves your changes.' },
        {
          name: 'Move its writing to, then delete',
          text: 'The category that gets the writing and the finished lines of the one you delete.',
          choices: ['Choose a category'],
          isOnlyPrompt: true,
          fromData: ['CategoryManagementPanel.tsx: paths.get(category.id)'],
        },
        {
          name: 'Delete category',
          text: 'Deletes the category after its writing has moved.',
        },
      ],
    },
    {
      title: 'Details',
      text: 'Your finished lines, the newest first. Copies that CoreLive kept of a note stand above them.',
      entries: [
        {
          name: 'Search finished lines',
          text: 'Finds finished lines by a word in them, or by the name of their category. [[⌘F]] leads to it, also from the note.',
          words: 'find look',
        },
        {
          name: 'Clear search',
          text: 'Empties the field, and all lines are back.',
        },
        {
          name: 'Change category',
          text: 'Opens a menu with your categories, and the current one is checked. Another one moves the line there. Its time and your notes stay as they are. Categories for notes are not in the menu.',
        },
        {
          name: 'Show more',
          text: 'Shows the next lines. The list also grows by itself while you scroll.',
        },
        {
          name: 'Export writing',
          text: 'Saves all notes and finished lines of this Mac in one file, where you choose. **Show in Finder** beside the result leads to it.',
        },
        {
          name: 'Copy this text',
          text: 'Copies the text of a copy that CoreLive kept, so that you can paste it anywhere.',
        },
        {
          name: 'Restore writing',
          covers: ['Restore writing', 'View restored writing'],
          text: 'Adds the kept copy to the end of a note. What is in the note stays, and the copy leaves the list.',
        },
        {
          name: 'Open note',
          text: 'Appears when a line is open again in another note than the one you see. It shows that note.',
        },
        {
          name: 'Dismiss',
          covers: ['Dismiss message'],
          text: 'Closes a message.',
        },
        {
          name: 'Close',
          text: 'Closes a form.',
        },
      ],
    },
    {
      title: 'When a finished line needs you',
      text: 'These stand at the top of **Details** when CoreLive Dashboard did not take a line. A line that only waits says so in its row.',
      entries: [
        {
          name: 'Sign in',
          text: 'Opens the sign-in window when your sign-in has ended.',
        },
        {
          name: 'Choose category',
          text: 'Appears when the category of a line was deleted. You choose another one.',
        },
        {
          name: 'Move writing',
          text: 'Moves the writing of a deleted category to another one.',
        },
        {
          name: 'Destination category',
          text: 'The category that gets the line or the writing.',
          choices: ['Choose a category'],
          isOnlyPrompt: true,
          fromData: ['RepairDialog.tsx: categoryName(category.id)'],
        },
        {
          name: 'Correct time',
          text: 'Opens a field for the right time.',
        },
        {
          name: 'Corrected time',
          text: 'The day and time when you finished the line. It cannot be in the future.',
        },
        {
          name: 'Compare versions',
          text: 'Shows both versions of a line that changed on this Mac and in CoreLive Dashboard.',
        },
        {
          name: 'Keep the version on this Mac',
          text: 'Uses the version of this Mac. The other text stays in **Details**, under “Recovery copies”.',
        },
        {
          name: 'Keep the Dashboard version',
          text: 'Uses the version of CoreLive Dashboard. The other text stays in **Details**, under “Recovery copies”.',
        },
        { name: 'Retry sync', text: 'Sends the line again.' },
        {
          name: 'Move',
          text: 'Gives the line the category that you chose.',
        },
        {
          name: 'Save time',
          text: 'Gives the line the time that you entered.',
        },
        { name: 'Cancel', text: 'Closes the window without a change.' },
      ],
    },
    {
      title: 'When your writing could not be saved or opened',
      entries: [
        {
          name: 'Show old files',
          text: 'Appears below the note after you opened a recovery copy. It shows the files that did not open.',
        },
        {
          name: 'Retry',
          text: 'Tries again to save or to open your writing.',
        },
        {
          name: 'Copy writing',
          text: 'Copies the note, so that you can paste it into another app and lose nothing.',
        },
        {
          name: 'Copy unsaved categories',
          text: 'Copies the notes of all categories that are not saved, with their names.',
        },
        {
          name: 'Preview recovery copy',
          text: 'Shows the newest good copy and its date.',
        },
        {
          name: 'Export files',
          text: 'Saves the files of CoreLive as they are, before you try anything else.',
        },
        {
          name: 'Show in Finder',
          text: 'Shows the files of CoreLive in Finder.',
        },
        {
          name: 'Use this copy',
          text: 'Opens CoreLive with that copy. The files that did not open stay on your Mac.',
        },
      ],
    },
  ],
}
