import { CATEGORY_COLORS } from '@corelive/desktop-contract/category'
import {
  SETTINGS_POPOVER_DEFAULT_HEIGHT_PX,
  SETTINGS_POPOVER_DEFAULT_WIDTH_PX,
  SHORTCUT_OPEN_SOUND_CUES,
} from '@corelive/desktop-contract/constants'
import {
  DEFAULT_LIVE_EDITOR_CLEAR_DELAY_MS,
  DEFAULT_LIVE_EDITOR_FONT_SIZE_PX,
  LIVE_EDITOR_CLEAR_DELAY_MAX_MS,
  LIVE_EDITOR_FONT_FAMILIES,
  LIVE_EDITOR_FONT_SIZE_MAX_PX,
  LIVE_EDITOR_FONT_SIZE_MIN_PX,
  LIVE_EDITOR_OPACITY_MIN,
  LIVE_EDITOR_TEXT_COLOR_PRESETS,
} from '@corelive/desktop-contract/live-editor-constants'
import {
  DAILY_LINE_MAX_LENGTH,
  DAILY_LINES_MAX,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { THEME_FAMILY_LABEL } from '@corelive/live-editor/themes'

import type { ReferencePage } from '../types'

import { capitalized } from './capitalized'

const labelsOf = (options: readonly { label: string }[]): string[] =>
  options.map(({ label }) => label)

const seconds = (milliseconds: number): number => milliseconds / 1000

/** Every setting and button in the Settings window of CoreLive for Mac. */
export const MAC_SETTINGS: ReferencePage = {
  slug: 'mac-settings',
  title: 'Settings',
  text: 'Press [[⌘,]] in CoreLive for Mac to open Settings. LiveEditor is the name of the window you write in. A change works at once, except where you see a Save button.',
  unit: ['setting or button', 'settings and buttons'],
  groups: [
    {
      title: 'General',
      entries: [
        {
          name: 'Show in Dock',
          words: 'dock hide app icon',
          text: 'Shows the CoreLive icon in the Dock. When it is off, the menus of CoreLive at the top of the screen are gone too. Then open it with your shortcut or with its icon at the top right.',
          starts: 'On',
        },
        {
          name: 'Show in menu bar',
          words: 'tray icon',
          text: 'Shows the CoreLive icon at the top right of the screen. Its menu opens LiveEditor, Settings and CoreLive Dashboard.',
          starts: 'On',
        },
        {
          name: 'Start at login',
          words: 'launch open automatically boot',
          text: 'Opens CoreLive when you log in to your Mac. CoreLive has to be in the Applications folder.',
          starts: 'Off',
        },
        {
          name: 'Move to Applications',
          words: 'install dmg downloads',
          text: 'Appears when CoreLive is not in the Applications folder. CoreLive moves there, and opens again. **Start at login**, the Chrome extension, updates and AI agents need it there.',
        },
        {
          name: 'Check for updates',
          text: 'Looks for a new version now. CoreLive also looks by itself, a few seconds after it opens and then every 4 hours.',
        },
        {
          name: 'Download',
          text: 'Appears when there is a new version. Nothing is downloaded before you click it.',
        },
        {
          name: 'Restart',
          text: 'Appears when the new version is ready. It saves your writing, and opens CoreLive again with that version. CoreLive also installs it when you quit.',
        },
        {
          name: 'Size of this window',
          covers: ['Size of this window', 'Reset size'],
          text: `**Reset size** makes the Settings window ${SETTINGS_POPOVER_DEFAULT_WIDTH_PX} by ${SETTINGS_POPOVER_DEFAULT_HEIGHT_PX} again. Drag an edge of the window to change its size.`,
        },
        {
          name: 'Settings file',
          covers: ['Settings file', 'Open config.json'],
          text: '**Open config.json** opens the file with your window and shortcut settings. You do not need it, because Settings changes the same values.',
        },
      ],
    },
    {
      title: 'Appearance',
      entries: [
        {
          name: 'Mode',
          words: 'dark light theme night',
          text: 'Light, dark, or the same as your Mac.',
          choices: ['Light', 'Dark', 'System'],
          starts: 'System',
        },
        {
          name: 'Palette',
          words: 'theme color',
          text: 'The colors of LiveEditor, Your year and Settings.',
          choices: Object.values(THEME_FAMILY_LABEL),
          starts: 'Default',
        },
        {
          name: 'Font',
          text: 'The font of your writing.',
          choices: labelsOf(LIVE_EDITOR_FONT_FAMILIES),
          starts: 'Sans-serif',
        },
        {
          name: 'Font size',
          text: `The size of your writing, from ${LIVE_EDITOR_FONT_SIZE_MIN_PX} to ${LIVE_EDITOR_FONT_SIZE_MAX_PX} px.`,
          starts: `${DEFAULT_LIVE_EDITOR_FONT_SIZE_PX} px`,
          words: 'bigger larger smaller text zoom',
        },
        {
          name: 'Text color',
          text: 'The color of your writing. These fit every palette. Accent is there with each palette except Default.',
          choices: labelsOf(LIVE_EDITOR_TEXT_COLOR_PRESETS),
          starts: 'Default',
        },
        {
          name: 'Custom',
          covers: ['Custom', 'Custom LiveEditor text color'],
          text: 'Any other color for your writing. It stays the same in light and in dark. CoreLive says so when it is hard to read in one of them.',
        },
        {
          name: 'Window opacity',
          words: 'transparent see through',
          text: `How solid the LiveEditor window is, from ${LIVE_EDITOR_OPACITY_MIN * 100}% to 100%. The slider in the ⋯ menu of LiveEditor is the same setting.`,
          starts: '100%',
        },
      ],
    },
    {
      title: 'LiveEditor',
      entries: [
        {
          name: 'Show on all desktops',
          words: 'spaces fullscreen follow',
          text: 'Shows LiveEditor on every desktop of your Mac. The switch in the ⋯ menu of LiveEditor is the same setting.',
          starts: 'Off',
        },
        {
          name: 'Keep on top',
          words: 'always pin float above front',
          text: 'Keeps LiveEditor above the windows of other apps.',
          starts: 'Off',
        },
        {
          name: 'Hide when switching apps',
          text: 'Hides LiveEditor when you click another app. Your writing is saved first, and the window comes back when you return to CoreLive. **Keep on top** is off while this is on.',
          starts: 'Off',
        },
        {
          name: 'Compact Header',
          words: 'smaller lower toolbar top bar height room space',
          text: 'Makes the row of buttons above the note lower, so the note has more room. The text keeps its size.',
          starts: 'Off',
        },
        {
          name: 'Show save and sync status',
          text: 'Says below the note whether your writing is saved on this Mac. With an account, a second line says when finished lines wait to be sent, and when you have to sign in again. If it is off, the line below the note is gone with its buttons, and **Undo** is a small arrow at the top. CoreLive still saves, and still tells you about a problem and about a new version.',
          starts: 'On',
        },
        {
          name: 'Show Today Ember',
          text: 'Shows how many lines you finished today, with a small colored square above the note.',
          starts: 'Off',
        },
        {
          name: 'Clear finished lines',
          words: 'remove hide completed automatically',
          text: 'Takes a finished line out of the note after a short time. The line is still in **Details** and in **Your year**.',
          starts: 'Off',
        },
        {
          name: 'Clear delay',
          text: `How long a finished line stays before it leaves the note, up to ${seconds(LIVE_EDITOR_CLEAR_DELAY_MAX_MS)} seconds. It needs **Clear finished lines**.`,
          starts: `${seconds(DEFAULT_LIVE_EDITOR_CLEAR_DELAY_MS)} seconds`,
        },
      ],
    },
    {
      title: 'Shortcuts & sound',
      entries: [
        {
          name: 'Shortcut',
          words: 'hotkey global keyboard open toggle show hide backspace',
          text: 'The keys that show and hide LiveEditor from any app. Click, then press the keys. [[⌘]], [[⌥]], [[⌃]] or [[⇧]] alone works too, and so does F1 to F24. [[esc]] cancels, and [[delete]] turns the shortcut off. Keys that macOS needs, such as those of Spotlight, are refused, and the button waits for other ones.',
          starts: '⌥ Space',
        },
        {
          name: 'Second shortcut',
          text: 'More keys for the same thing. They have to differ from the first ones.',
          starts: 'Not set',
        },
        {
          name: 'Sound when LiveEditor opens',
          words: 'mute silent audio noise',
          text: 'Plays a short sound when a shortcut shows or hides LiveEditor.',
          starts: 'On',
        },
        {
          name: 'Which sound',
          text: 'Which sound it is. **Shuffle all** plays another one each time.',
          choices: ['Shuffle all', ...labelsOf(SHORTCUT_OPEN_SOUND_CUES)],
          starts: 'Shuffle all',
        },
        { name: 'Preview', text: 'Plays the chosen sound.' },
      ],
    },
    {
      title: 'Shortcuts & sound',
      entries: [
        {
          name: 'Shortcut',
          words: 'hotkey global keyboard open toggle show hide backspace',
          text: 'The keys that show and hide LiveEditor from any app. Click, then press the keys. [[⌘]], [[⌥]], [[⌃]] or [[⇧]] alone works too, and so does F1 to F24. [[esc]] cancels, and [[delete]] turns the shortcut off. Keys that macOS needs, such as those of Spotlight, are refused, and the button waits for other ones.',
          starts: '⌥ Space',
        },
        {
          name: 'Second shortcut',
          text: 'More keys for the same thing. They have to differ from the first ones.',
          starts: 'Not set',
        },
        {
          name: 'Sound when LiveEditor opens',
          words: 'mute silent audio noise',
          text: 'Plays a short sound when a shortcut shows or hides LiveEditor.',
          starts: 'On',
        },
        {
          name: 'Which sound',
          text: 'Which sound it is. **Shuffle all** plays another one each time.',
          choices: ['Shuffle all', ...labelsOf(SHORTCUT_OPEN_SOUND_CUES)],
          starts: 'Shuffle all',
        },
        { name: 'Preview', text: 'Plays the chosen sound.' },
      ],
    },
    {
      title: 'Daily lines',
      entries: [
        {
          name: 'Daily lines',
          words: 'every day routine habit repeat recurring template',
          text: `Lines that CoreLive adds to a note once a day, one in each row. Up to ${DAILY_LINES_MAX} lines of ${DAILY_LINE_MAX_LENGTH} characters. An empty list turns it off.`,
          starts: 'Empty',
        },
        {
          name: 'Add to',
          text: 'The category whose note gets the daily lines.',
          starts: 'General',
          fromData: ['DailyLinesSetting.tsx: paths.get(category.id)'],
        },
        {
          name: 'Save',
          text: 'Saves the list of daily lines. In the form of a category it saves the category.',
        },
      ],
    },
    {
      title: 'Categories',
      text: 'LiveEditor has the same form. **Manage categories…** in its menu opens it.',
      entries: [
        { name: 'New category', text: 'Opens an empty form.' },
        { name: 'Edit', text: 'Opens the form of the category in this row.' },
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
          text: 'Puts the category inside another one. A category that holds others stays at the top level.',
          choices: ['Top level'],
          starts: 'Top level',
          isOnlyPrompt: true,
          fromData: ['CategoryManagementPanel.tsx: category'],
        },
        {
          name: 'For notes',
          text: 'Makes this a place for notes. [[⌘ Enter]] starts a new line there, and no line is finished.',
          starts: 'Off',
        },
        {
          name: 'Create',
          text: 'Makes the category. LiveEditor stays at the note that is open there.',
        },
        {
          name: 'Open it',
          text: 'Appears after you made a category. It opens its note in LiveEditor.',
        },
        {
          name: 'Move its writing to, then delete',
          text: 'The category that gets the writing and the finished lines of the one you delete.',
          choices: ['Choose a category'],
          isOnlyPrompt: true,
          fromData: ['CategoryManagementPanel.tsx: paths.get(category.id)'],
        },
        {
          name: 'Delete category',
          text: 'Deletes the category, and its writing moves. Its subcategories go to the top level, and **Daily lines** follow the writing. General cannot be deleted.',
        },
        {
          name: 'Undo',
          text: 'Appears after you deleted a category, and brings it back with its note, its place and its subcategories. It is there until you make another change, open another section or close Settings.',
        },
      ],
    },
    {
      title: 'Connections',
      text: 'AI agents have one line each, with their state. The extension for Chrome stands below them.',
      entries: [
        {
          name: 'Connect',
          text: 'Lets the agent beside it use CoreLive, with the command of the agent itself.',
          words: 'mcp claude code codex gemini antigravity devin',
        },
        {
          name: 'Disconnect',
          text: 'Takes the connection away. A session that is open may keep CoreLive until it ends.',
        },
        {
          name: 'Connect again',
          text: 'Appears when the agent uses another copy of CoreLive, or when another program has the name corelive. It puts this CoreLive in its place.',
        },
        {
          name: 'Install page',
          text: 'Appears when CoreLive did not find the agent on this Mac. It opens the page of its maker in your browser.',
        },
        {
          name: 'Copy',
          also: ['Copied'],
          text: 'Copies the text beside it: the first question for a new agent, a command for Terminal, or the command below “Another agent”.',
        },
        {
          name: 'Chrome extension',
          words: 'browser web page',
          text: 'Lets the CoreLive extension in Chrome add the page you read to your finished lines. CoreLive has to be in the Applications folder.',
          starts: 'Off',
        },
        {
          name: 'How to add it to Chrome',
          text: 'Opens the steps for the extension. They also open when you turn on the switch. It is there when CoreLive is in the Applications folder.',
        },
        {
          name: 'Show extension folder',
          text: 'Shows the folder with the extension in Finder. You drop this folder into Chrome once.',
        },
      ],
    },
    {
      title: 'Account',
      text: 'You need an account only for CoreLive Dashboard.',
      entries: [
        {
          name: 'Sign in',
          text: 'Opens the sign-in window. When the account of this Mac was deleted, you can sign in with another one.',
          also: ['Try again'],
        },
        {
          name: 'Connect this Mac',
          text: 'Appears after you sign in. It starts sending the finished lines and categories of this Mac to your account.',
        },
        {
          name: 'Not now',
          text: 'Signs out again without connecting. Nothing is sent.',
        },
        {
          name: 'Open CoreLive Dashboard',
          text: 'Opens CoreLive Dashboard in your browser.',
        },
        {
          name: 'Sign out',
          text: 'Ends the connection with your account. Your writing stays on this Mac.',
          also: ['Signing out…'],
        },
        {
          name: 'Open LiveEditor',
          text: 'Appears when LiveEditor could not save your writing before the sign-out. It shows you the note.',
        },
        {
          name: 'Clear again',
          text: 'Appears when some sign-in data is still on this Mac after you signed out. It removes that data.',
        },
        {
          name: 'Sync details',
          text: 'Appears when this Mac has an account. It opens the page that lists changes which need a decision, and what happened before.',
          also: ['1 change needs a look', 'changes need a look'],
        },
      ],
    },
    {
      title: 'Sync details',
      text: 'A change can happen on this Mac and in CoreLive Dashboard at the same time. Then this page shows both, and you choose.',
      entries: [
        { name: 'Back to Account', text: 'Closes the page.' },
        {
          name: 'Use “…”',
          covers: ['Use'],
          text: 'Keeps the value of this Mac. The button shows the value.',
        },
        {
          name: 'Keep “…”',
          covers: ['Keep'],
          text: 'Keeps the value of CoreLive Dashboard. The button shows the value.',
        },
        {
          name: 'Keep it on CoreLive Dashboard',
          text: 'Leaves a category in CoreLive Dashboard that could not be removed there.',
        },
        {
          name: 'Choose another name',
          text: 'Opens a field for a name that is not used yet.',
          also: ['Rename'],
        },
        { name: 'New name', text: 'The field for that name.' },
        { name: 'Save name', text: 'Saves that name.' },
        {
          name: 'Open recovery copies',
          text: 'Opens LiveEditor, where Details lists copies of earlier writing.',
        },
      ],
    },
    {
      title: 'In every section',
      isRare: true,
      entries: [
        {
          name: 'Search settings',
          text: 'Finds a setting by its name, or by a word like “theme”, “hotkey” or “mute”. Click one, or press Return for the first. CoreLive goes to the setting, and marks it for a moment.',
          words: 'find search',
          fromData: ['SettingsNavigation.tsx: setting.name'],
        },
        {
          name: 'Look in the help',
          text: 'Appears when no setting fits your words. It opens this help in your browser.',
        },
        {
          name: 'Help',
          text: 'Opens this help in your browser. It is at the lower left.',
          words: 'documentation help website',
        },
        {
          name: 'Read more',
          text: 'Opens the article about the section in your browser.',
        },
        {
          name: 'Reset',
          text: 'Appears beside a setting after you changed it, and brings back its first value. Fonts, colors, sliders and the first shortcut have it. For **Clear delay**, **Clear finished lines** has to be on.',
        },
        {
          name: 'The list of sections',
          covers: [
            'General',
            'Appearance',
            'LiveEditor',
            'Shortcuts & sound',
            'Categories',
            'Connections',
            'Account',
            'Current settings section',
          ],
          text: 'Changes the section. It is on the left, and at the top when the window is narrow. **Daily lines** and **Categories** say “Not saved” until you click **Save** or **Cancel** there.',
          choices: [
            'General',
            'Appearance',
            'LiveEditor',
            'Shortcuts & sound',
            'Daily lines',
            'Categories',
            'Connections',
            'Account',
          ],
        },
        {
          name: 'Cancel',
          text: 'Closes a form or a question without a change. In **Daily lines** it brings back the saved list. A changed form of a category stays open until you click **Save** or **Cancel**.',
        },
        {
          name: 'Close',
          text: 'Closes the form of a category that is gone from this Mac.',
        },
      ],
    },
  ],
}
