import type { ReferencePage } from '../types'

/** Every item of the menu bar, and of the menu of the CoreLive icon at the top right. */
export const MENUS: ReferencePage = {
  slug: 'menus',
  title: 'Menus',
  text: 'All items of the menu bar at the top of the screen, and of the CoreLive icon on its right side.',
  unit: ['menu item', 'menu items'],
  picture: 'menu-bar-icon',
  groups: [
    {
      title: 'CoreLive',
      entries: [
        {
          name: 'About CoreLive',
          text: 'Shows the version.',
        },
        { name: 'Settings...', keys: '⌘,', text: 'Opens Settings.' },
        {
          name: 'Check for Updates...',
          text: 'Looks for a new version now, and shows the answer in **Settings ▸ General**. When a new version is there, the item names it, and leads to its buttons.',
        },
        {
          name: 'Services',
          text: 'Actions of other apps on your Mac. macOS fills this menu.',
        },
        { name: 'Hide CoreLive', keys: '⌘H', text: 'Hides all its windows.' },
        {
          name: 'Hide Others',
          text: 'Hides the windows of all other apps.',
        },
        { name: 'Show All', text: 'Shows the windows of all apps again.' },
        {
          name: 'Quit CoreLive',
          keys: '⌘Q',
          text: 'Saves your writing and quits. The shortcut works again when CoreLive is open.',
          words: 'close exit stop app',
        },
      ],
    },
    {
      title: 'File',
      entries: [
        {
          name: 'New Line',
          text: 'Opens the window you write in, with the caret on a new line at the end of the note. In a CoreLive window, [[⌘N]] does the same.',
        },
        {
          name: 'Open File…',
          keys: '⌘O',
          text: 'Opens a text file as a note. It gets a new category with the name of the file, and the category is marked **For notes**.',
        },
        {
          name: 'Save to File',
          keys: '⌘S',
          text: 'Writes the note to its file. The first time, it asks where to save.',
        },
        {
          name: 'Save to File As…',
          keys: '⇧⌘S',
          text: 'Writes the note to another file. From then on that file belongs to the note.',
        },
      ],
    },
    {
      title: 'Edit',
      text: 'These change text, as in every app. Right after you finish a line, [[⌘Z]] also takes that back.',
      entries: [
        {
          name: 'Undo',
          keys: '⌘Z',
          text: 'Takes back the last change of the text.',
        },
        { name: 'Redo', keys: '⇧⌘Z', text: 'Makes that change again.' },
        {
          name: 'Finish the Line',
          keys: '⌘ Enter',
          text: 'Finishes the line with the caret, or all lines that you selected.',
          words: 'complete done check off',
        },
        { name: 'Cut', keys: '⌘X', text: 'Cuts the selected text.' },
        { name: 'Copy', keys: '⌘C', text: 'Copies the selected text.' },
        { name: 'Paste', keys: '⌘V', text: 'Pastes at the caret.' },
        { name: 'Select All', keys: '⌘A', text: 'Selects the whole note.' },
      ],
    },
    {
      title: 'View',
      entries: [
        {
          name: 'Your Year',
          keys: '⌘Y',
          text: 'Shows the last 365 days with the lines you finished on this Mac, or goes back to the note.',
        },
        {
          name: 'Details',
          keys: '⌘D',
          text: 'Shows the list of your finished lines, or goes back to the note.',
        },
        {
          name: 'Actual Size',
          keys: '⌘0',
          text: 'Shows the window at its normal size again.',
        },
        { name: 'Zoom In', keys: '⌘+', text: 'Makes everything larger.' },
        { name: 'Zoom Out', keys: '⌘-', text: 'Makes everything smaller.' },
        {
          name: 'Toggle Fullscreen',
          keys: '⌃⌘F',
          text: 'Fills the screen with the window, or goes back.',
        },
      ],
    },
    {
      title: 'Window',
      entries: [
        {
          name: 'Minimize',
          keys: '⌘M',
          text: 'Puts the window into the Dock.',
        },
        {
          name: 'Close',
          keys: '⌘W',
          text: 'Closes the window. Your shortcut opens LiveEditor again, with your writing in it.',
        },
        {
          name: 'Show or Hide LiveEditor',
          text: 'Shows LiveEditor, or hides it when it is there.',
        },
        {
          name: 'Bring All to Front',
          text: 'Puts all CoreLive windows in front of other apps.',
        },
      ],
    },
    {
      title: 'Help',
      entries: [
        { name: 'Learn More', text: 'Opens corelive.app in your browser.' },
        { name: 'Documentation', text: 'Opens this help.' },
        {
          name: 'Report Issue',
          text: 'Opens the list of known problems on GitHub, where you can add one.',
        },
        {
          name: 'Keyboard Shortcuts',
          keys: '⌘/',
          text: 'Lists the keys you chose, and those of the menus.',
        },
      ],
    },
    {
      title: 'Menu bar icon',
      text: 'Click the CoreLive icon at the top right of the screen.',
      entries: [
        {
          name: 'Open Dashboard in browser ↗',
          text: 'Opens CoreLive Dashboard.',
        },
        {
          name: 'Show or Hide LiveEditor',
          text: 'Shows LiveEditor, or hides it. If you have a shortcut, it is beside it.',
        },
        { name: 'Settings', text: 'Opens Settings.' },
        {
          name: 'Quit',
          text: 'Saves your writing and quits CoreLive.',
          words: 'close exit stop app',
        },
      ],
    },
  ],
}
