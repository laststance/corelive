import { CATEGORY_COLORS } from '@corelive/desktop-contract/category'
import {
  DEFAULT_LIVE_EDITOR_TOAST_DURATION_MS,
  LIVE_EDITOR_OPACITY_MIN,
} from '@corelive/desktop-contract/live-editor-constants'

import type { ReferencePage } from '../types'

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
          name: 'Details',
          mark: 1,
          text: 'Opens the list of your finished lines. The name changes when something needs you: **Attention** for a decision or a sign-in, **Not saved** when your writing could not be saved.',
          also: ['Attention', 'Not saved', 'Saving'],
        },
        {
          name: 'Your year',
          mark: 2,
          text: 'Shows each of the last 365 days with the lines you finished on this Mac. [[⌘Y]] does the same.',
        },
        {
          name: 'The arrow beside Your year',
          mark: 3,
          covers: ['Undo last completion'],
          text: `Puts the line you just finished back. The arrow stays for ${DEFAULT_LIVE_EDITOR_TOAST_DURATION_MS / 1000} seconds, and Settings can change that.`,
        },
        {
          name: 'Follow Spaces',
          mark: 4,
          text: 'Shows LiveEditor on every desktop of your Mac.',
          starts: 'Off',
        },
        {
          name: '✕',
          mark: 5,
          covers: ['Close LiveEditor'],
          text: 'Hides LiveEditor. Your writing is saved first, and CoreLive keeps running.',
        },
        {
          name: 'The name of the category',
          mark: 6,
          covers: ['Writing category'],
          text: 'Opens the menu.',
        },
        {
          name: 'Opacity',
          mark: 7,
          text: `How solid the window is, from ${LIVE_EDITOR_OPACITY_MIN * 100}% to 100%.`,
          starts: '95%',
        },
        {
          name: 'The note',
          mark: 8,
          covers: ['Write one thing'],
          text: 'The place for your writing. [[⌘ Enter]] finishes the line you are in.',
        },
        {
          name: 'Keep line',
          text: 'Does the same as [[⌘ Enter]], for a person who writes on a touch screen.',
        },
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
        {
          name: 'Today',
          text: 'Goes back to today.',
        },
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
      text: 'It opens from the name of the category above your writing.',
      entries: [
        {
          name: 'Search categories',
          text: 'Finds a category by its name. The arrow keys and [[Enter]] choose one.',
        },
        {
          name: 'A category in the list',
          text: 'Shows the note of that category.',
          covers: [],
          fromData: [
            'SharedCategoryPicker.tsx: hierarchy.paths.get(category.id)',
          ],
        },
        { name: 'Create category…', text: 'Opens an empty form.' },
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
          text: 'The color that marks the category in CoreLive Dashboard.',
          choices: CATEGORY_COLORS,
          starts: 'blue',
        },
        {
          name: 'Inside',
          text: 'Puts the category inside another one. There are two levels.',
          choices: ['Top level'],
          isOnlyPrompt: true,
          starts: 'Top level',
          fromData: ['CategoryManagementPanel.tsx: category.name'],
        },
        {
          name: 'For notes',
          text: 'Makes this a place for notes, where nothing is finished.',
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
      text: 'Finished lines, changes that wait, and “Preserved writing”: copies that CoreLive kept of a note.',
      entries: [
        {
          name: 'Undo',
          text: 'Takes the finish away and puts the line back in its note. There is no time limit.',
        },
        {
          name: 'Change category',
          text: 'Moves a finished line to another category. Its time and your notes stay as they are.',
        },
        {
          name: 'Export writing',
          text: 'Saves a file with all your writing where you choose.',
        },
        {
          name: 'Previous',
          text: 'Shows the 20 entries before these.',
        },
        { name: 'Next', text: 'Shows the 20 entries after these.' },
        {
          name: 'Copy preserved writing',
          text: 'Copies the text of a copy that CoreLive kept, so that you can paste it anywhere.',
        },
        {
          name: 'Restore writing',
          // A restored copy leaves the list, so nobody gets to see the second button.
          covers: ['Restore writing', 'View restored writing'],
          text: 'Adds the kept copy to the end of a note. What is in the note stays, and the copy leaves the list. When you compare versions and the line was undone in your account, the button puts the line back into its note, and it is open again.',
        },
        {
          name: 'View',
          text: 'Appears when a line went back into another note. It shows that note.',
        },
        {
          name: 'Dismiss',
          covers: ['Dismiss', 'Dismiss message'],
          text: 'Closes a message.',
        },
        { name: 'Close', text: 'Closes **Details**, **Your year** or a form.' },
        {
          name: 'Retry details',
          text: 'Loads the lists again when they could not be read.',
        },
      ],
    },
    {
      title: 'When a finished line needs you',
      text: 'These appear in Details when CoreLive Dashboard could not take a finished line as it is.',
      entries: [
        {
          name: 'Sign in to sync completions',
          text: 'Opens the sign-in window when your sign-in has ended.',
          also: ['Sign in'],
        },
        {
          name: 'Choose category',
          text: 'Appears when the category was removed in CoreLive Dashboard. You choose another one, and all writing of the removed category moves there.',
        },
        {
          name: 'Move writing',
          text: 'Moves the writing of a removed category to another one.',
        },
        {
          name: 'Destination category',
          text: 'The category that gets the line or the writing.',
          choices: ['Choose a category'],
          isOnlyPrompt: true,
          fromData: ['NativeDetails.tsx: categoryName(category.id)'],
        },
        { name: 'Correct time', text: 'Opens a field for the right time.' },
        {
          name: 'Corrected time',
          text: 'The day and time when you finished the line. It cannot be in the future.',
        },
        {
          name: 'Compare versions',
          text: 'Shows both versions of a line that changed on this Mac and in your account.',
        },
        { name: 'Keep server', text: 'Keeps the version of your account.' },
        {
          name: 'Apply my version',
          text: 'Keeps the version of this Mac. The other one stays under “Preserved writing”.',
        },
        { name: 'Retry sync', text: 'Sends the line again.' },
        {
          name: 'Confirm',
          text: 'Does what the window describes.',
          also: ['Move'],
        },
        { name: 'Cancel', text: 'Closes the window without a change.' },
      ],
    },
    {
      title: 'When your writing could not be saved or opened',
      entries: [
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
          name: 'Export files',
          text: 'Saves the files of CoreLive as they are, before you try anything else.',
        },
        {
          name: 'Preview recovery copy',
          text: 'Shows the newest good copy and its date.',
        },
        {
          name: 'Use this copy',
          text: 'Opens CoreLive with that copy. The original files stay on your Mac.',
        },
      ],
    },
  ],
}
