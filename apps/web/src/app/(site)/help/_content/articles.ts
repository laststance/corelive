import { DEFAULT_LIVE_EDITOR_TOAST_DURATION_MS } from '@corelive/desktop-contract/live-editor-constants'
import { DAILY_LINES_MAX } from '@corelive/desktop-contract/offline-workspace-v2'

import { ALL_RELEASES_URL, REPOSITORY_URL } from '../../download/releasesUrl'

import { AGENT_TOOLS } from './reference/agentTools'
import type { Step, Topic } from './types'

/** The helper inside the installed app that AI agents start. */
const AGENT_COMMAND = '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp'

/** What a settings file says about CoreLive. */
const AGENT_ENTRY = { command: AGENT_COMMAND, args: [] }

/** The folder that holds all writing. */
const WRITING_FOLDER = '~/Library/Application Support/CoreLive/offline/'

/** A new report with the questions that every report has to answer. */
const NEW_REPORT_URL = `${REPOSITORY_URL}/issues/new?body=${encodeURIComponent(
  [
    '**What I did**',
    '**What happened**',
    '**What I expected**',
    '**Version of CoreLive**, from Settings ▸ General',
    '**Version of macOS**, from Apple menu ▸ About This Mac',
  ].join('\n\n\n'),
)}`

const TOOL_COUNT = AGENT_TOOLS.reduce((sum, { tools }) => sum + tools.length, 0)

const UNDO_SECONDS = DEFAULT_LIVE_EDITOR_TOAST_DURATION_MS / 1000

/** How to copy all writing. The article about copies and the one about the alpha both have it. */
const COPY_STEPS: readonly Step[] = [
  'Quit CoreLive with [[⌘Q]]. If you connected an AI agent, end its sessions first, because it can open CoreLive again.',
  {
    text: 'In Finder, open the __Go__ menu, choose __Go to Folder…__, paste this, and press [[Enter]].',
    copy: [
      {
        what: 'the folder',
        text: '~/Library/Application Support/CoreLive/',
      },
    ],
  },
  'Hold [[⌥]], and drag the folder `offline` to another place, such as another disk.',
]

/** The folder with the writing is there only after the first start. */
const FOLDER_IS_MISSING = {
  sign: 'Finder does not find the folder?',
  text: 'Open CoreLive once. It makes the folder then.',
}

/**
 * All articles, in the order of the start page.
 *
 * Write only what you checked in the code or by using the app. `types.ts` explains the marks.
 */
export const TOPICS: readonly Topic[] = [
  {
    title: 'Write and finish',
    articles: [
      {
        slug: 'install',
        question: 'How do I install CoreLive?',
        answer:
          'Download it, open it, and write your first line. After that, CoreLive moves to your Applications folder with one click.',
        before:
          'CoreLive runs on a Mac with Apple silicon and macOS 13 or later. [Look at your Mac](/help/requirements), if you are not sure.',
        steps: [
          {
            text: '[Download CoreLive](/download). When Safari asks, click __Allow__.',
            picture: 'safari-question',
          },
          'With Safari, click Downloads in the Dock, and then CoreLive. With another browser, open the file, and then CoreLive in the window that appears.',
          {
            text: 'When macOS asks, click __Open__.',
            picture: 'macos-question',
          },
          'Write one thing, and press [[⌘ Enter]].',
          {
            text: 'Click **Move to Applications** below the note. CoreLive moves there, and opens again with the same text.',
            picture: 'move-to-applications',
          },
        ],
        ways: [
          {
            title: 'Move it yourself',
            text: 'You can also drag CoreLive to the Applications folder in Finder, and open it there.',
          },
        ],
        worked:
          'CoreLive is in your Applications folder, and your line is crossed out.',
        stuck: [
          {
            sign: 'A message appears?',
            text: '[What if CoreLive does not open?](/help/does-not-open) explains each one.',
          },
          {
            sign: 'You do not see **Move to Applications**?',
            text: 'Look in **Settings ▸ General**. If the button is not there either, CoreLive is in your Applications folder already.',
          },
        ],
        notes: [
          '**Start at login**, updates, the Chrome extension and AI agents need CoreLive in the Applications folder.',
          'macOS can ask for the name and password of an administrator, if your account may not change that folder.',
        ],
        explains: [
          'mac-settings#general-move-to-applications',
          'live-editor#around-your-writing-move-to-applications',
        ],
        related: [
          'requirements',
          'first-line',
          'does-not-open',
          'updates',
          'free',
        ],
        words:
          'install setup set up download dmg applications folder move drag open first time start',
      },
      {
        slug: 'first-line',
        question: 'How do I write my first line?',
        answer:
          'Open CoreLive, write a line, and press [[⌘ Enter]]. The line is finished, and it stays in your note.',
        steps: [
          'Open CoreLive. The window opens with an empty note. If you do not have CoreLive yet, [download it](/download).',
          'Write one thing, for example: Water the plants.',
          'Press [[⌘ Enter]], or click **Finish the line** below the note. CoreLive puts a check mark in front of the line, and the words are crossed out.',
          'Press [[Enter]], and write the next one, for example: Call the dentist.',
        ],
        worked: 'The words are crossed out.',
        stuck: [
          {
            sign: 'You got a new line instead?',
            text: 'Hold [[⌘]] while you press [[Enter]]. If nothing is crossed out even then, the category is for notes: [Why does ⌘ return only make a new line?](/help/enter-starts-a-new-line)',
          },
        ],
        notes: [
          'You need no account and no connection. CoreLive saves while you type.',
          'You can also write many lines first, and finish them later in any order.',
        ],
        picture: 'first-line',
        explains: ['live-editor#around-your-writing-the-note'],
        related: ['finish-a-line', 'undo', 'categories', 'open-from-any-app'],
        words:
          'how to start starting begin beginner new getting started tutorial guide introduction task todo use',
      },
      {
        slug: 'finish-a-line',
        question: 'How do I finish a line?',
        answer: 'Click in the line, and press [[⌘ Enter]].',
        steps: [
          'Click anywhere in the line, here in Water the plants. The arrow keys bring you there too.',
          'Press [[⌘ Enter]], or click **Finish the line** below the note. CoreLive puts a check mark in front of the line.',
        ],
        worked:
          'The words are crossed out. With **Clear finished lines** on, the line leaves the note instead.',
        stuck: [
          {
            sign: 'You got a new line instead?',
            text: 'Hold [[⌘]] while you press [[Enter]]. If nothing is crossed out even then, the category is for notes: [Why does ⌘ return only make a new line?](/help/enter-starts-a-new-line)',
          },
        ],
        notes: [
          'Select several lines, and [[⌘ Enter]] finishes all of them.',
          'On an empty line right below an open one, [[⌘ Enter]] finishes the line above.',
          'The list of finished lines keeps the first 255 characters of a line. The note keeps all of them.',
        ],
        picture: 'finished-line',
        explains: [
          'live-editor#around-your-writing-finish-the-line',
          'live-editor#around-your-writing-keep-line',
        ],
        related: ['undo', 'clear-finished-lines', 'enter-starts-a-new-line'],
        words:
          'enter return complete checkmark bracket brackets square done check off tick mark checkbox cross out strike task todo',
      },
      {
        slug: 'undo',
        question: 'How do I bring a finished line back?',
        answer:
          'Press [[⌘Z]] right after you finish it, or **Undo** below the note. Later, **Undo** is beside the line in **Details**. There is no time limit.',
        steps: [
          'Click **Details** at the top of the window.',
          'Find the line under “Finished lines”. The newest one is at the top. If there are more than 20, you can type a word into **Search finished lines**.',
          'Click **Undo** beside it. The line is open again in its note.',
        ],
        worked: 'The line is in its note again, and it is open.',
        stuck: [
          {
            sign: 'You do not see the line?',
            text: 'Scroll down in **Details**, or click **Your year** and then the day. If it is in neither: [Where did my line go?](/help/line-is-gone)',
          },
          {
            sign: 'The line has no **Undo**?',
            text: 'Its text is only on CoreLive Dashboard, and CoreLive says so beside it.',
          },
        ],
        stepsTitle: 'Bring back a line from earlier',
        notes: [
          `**Undo** below the note goes away after ${UNDO_SECONDS} seconds. You can change that with **Show Undo for** in **Settings ▸ LiveEditor**.`,
          'If a line is only in the wrong category, click **Change category** instead. Its time stays.',
          'You want the line finished after all? Press [[⇧⌘Z]] right after [[⌘Z]], or click **Finish again** in **Details**. The line has its old time.',
          'If **Show save and sync status** is off, **Undo** is a small arrow at the top of the window.',
        ],
        picture: 'details',
        explains: [
          'mac-settings#liveeditor-show-undo-for',
          'live-editor#around-your-writing-undo',
          'live-editor#around-your-writing-finish-again',
        ],
        related: [
          'finish-a-line',
          'categories',
          'reference/live-editor#around-your-writing-undo',
        ],
        words:
          'undo mistake wrong accident restore reopen uncheck unfinish return history strikethrough restore',
      },
      {
        slug: 'change-a-finished-line',
        question: 'Can I change a finished line or its time?',
        answer:
          'You can change its category and its words. You cannot change its time, except in two special cases.',
        ways: [
          {
            title: 'Change its category',
            text: 'Its time stays as it is.',
            steps: [
              'Click **Details** at the top of the window.',
              'Click **Change category** beside the line.',
              'Choose the other category, and click **Move**.',
            ],
            picture: 'two-finished-lines',
          },
          {
            title: 'Change its words',
            text: '**Details** and **Your year** keep the words that you finished. So bring the line back, and finish it again. It gets a new time then, and the old one is lost.',
            steps: [
              'Click **Details**, and **Undo** beside the line. The line is open again in its note.',
              'Click **Back to note**. If the line went back into another note, click **Open note** instead.',
              'Change the words.',
              'Press [[⌘ Enter]]. The line now has the time of this moment.',
            ],
          },
          {
            title: 'Change its time, or add a line for yesterday',
            text: 'There is no button for it. These are the two special cases. When CoreLive Dashboard does not accept a time, **Details** has **Correct time** beside the line. And an [AI agent](/help/ai-agents) that you connected can add a line for yesterday, or change the time of a line of the last two days that is not in your account yet.',
          },
        ],
        worked:
          '**Details** shows the line with its new category or its new words.',
        stuck: [
          {
            sign: 'You do not see the line?',
            text: 'Scroll down in **Details**, or [find it another way](/help/find-a-line).',
          },
        ],
        explains: ['live-editor#details-change-category'],
        related: [
          'undo',
          'find-a-line',
          'reference/agent-tools#correct_completion_time',
        ],
        words:
          'edit change rename correct fix typo time date yesterday earlier past add late forgot wrong move category',
      },
      {
        slug: 'find-a-line',
        question: 'How do I find an old line?',
        answer:
          'Click **Details**, and look through your finished lines. If you have more than 20, you can search them for a word.',
        ways: [
          {
            title: 'You know a word',
            text: 'The search looks through all finished lines of this Mac. It is there if you have more than 20 of them.',
            steps: [
              'Click **Details** at the top of the window.',
              'Type the word into **Search finished lines**.',
            ],
            picture: 'search-lines',
          },
          {
            title: 'You know the day',
            text: 'Click **Your year** at the top of the window, and click the day. It has the last 365 days. Older lines are in **Details**.',
          },
          {
            title: 'You finished it on another Mac',
            text: 'Open [CoreLive Dashboard](/help/dashboard), and click **Search**. It has the lines of all Macs that you connected.',
          },
          {
            title: 'The line is still open',
            text: 'It is in the note of its category. CoreLive has no search for the text of notes.',
          },
        ],
        worked:
          'You see the line. A finished line also shows its day, its time and its category.',
        stuck: [
          {
            sign: 'It is in none of these places?',
            text: '[Where did my line go?](/help/line-is-gone)',
          },
        ],
        explains: [
          'dashboard#today-and-your-year-search',
          'dashboard#the-journal-the-search-field',
          'live-editor#details-search-finished-lines',
        ],
        related: ['your-year', 'line-is-gone', 'dashboard', 'undo'],
        words:
          'search find look old earlier history past notes text word filter when did',
      },
      {
        slug: 'your-year',
        question: 'How do I see my year?',
        answer:
          'Press [[⌘Y]] in CoreLive. Each cell is one of the last 365 days, and its color is stronger when you finished more lines.',
        steps: [
          'Click **Your year** at the top of the window, or [[⌘Y]].',
          'Click a day. Below the cells, you see its lines with their time and category.',
          'Click **Back to note** to go on writing.',
        ],
        worked: 'You see a cell for each of the last 365 days.',
        stuck: [
          {
            sign: 'A line is missing?',
            text: 'You may have finished it on another Mac. [CoreLive Dashboard](/help/dashboard) shows the lines of all Macs that you connect.',
          },
        ],
        notes: [
          'Each line there has **Undo**, as in **Details**. If you have more than one category, it has **Change category** too.',
          'It needs no account, and it shows the lines you finished on this Mac.',
          'Pages from Chrome and lines from an AI agent count too. A line that you undo does not.',
          'After a click on a cell, the arrow keys go from day to day and from week to week. The button with the calendar opens any day of the year.',
          'A ring marks the fullest day of each month.',
        ],
        picture: 'year',
        explains: [
          'live-editor#around-your-writing-your-year',
          'menus#view-your-year',
          'live-editor#your-year-a-day',
        ],
        related: ['finish-a-line', 'dashboard', 'reference/live-editor'],
        words:
          'year heatmap history statistics calendar review activity past days journal',
      },
      {
        slug: 'clear-finished-lines',
        question: 'Can finished lines leave my note?',
        answer:
          'Yes. Turn on **Clear finished lines** in **Settings ▸ LiveEditor**, and each line leaves the note after you finish it. It stays in **Details**.',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **LiveEditor** on the left.',
          'Turn on **Clear finished lines**. It is under “When a line is finished”.',
          'Set **Clear delay** to how long a line stays after you finish it.',
        ],
        worked: 'You finish a line, and it leaves the note after a moment.',
        stuck: [
          {
            sign: 'An older line is still there?',
            text: 'Lines that you finished before you turned it on stay. Delete them like any text.',
          },
          {
            sign: 'New ones stay too long?',
            text: 'Move **Clear delay** to the left.',
          },
        ],
        notes: [
          'When you turn it off again, lines that have left do not come back by themselves. **Undo** in **Details** brings one back, and it is open then.',
          'A line that left the note is still in **Details** and in **Your year**.',
          'You can also delete a finished line from the note yourself, like any text. It stays in **Details** too.',
        ],
        picture: 'settings-clear',
        explains: [
          'mac-settings#liveeditor-clear-finished-lines',
          'mac-settings#liveeditor-clear-delay',
        ],
        related: [
          'finish-a-line',
          'undo',
          'reference/mac-settings#liveeditor-clear-finished-lines',
        ],
        words:
          'delete remove erase hide disappear clean empty archive done completed',
      },
    ],
  },
  {
    title: 'Fix a problem',
    articles: [
      {
        slug: 'does-not-open',
        question: 'What if CoreLive does not open?',
        answer:
          'Look for what you see: a message, or nothing at all. Nothing on this page deletes your saved writing.',
        ways: [
          {
            group: 'No message',
            title: 'Nothing happens when you open it',
            steps: [
              'Open CoreLive once more from the Applications folder. If it was open without a window, the window comes back now.',
              'If you see no window, restart your Mac, and open CoreLive again.',
              'If that does not help, end CoreLive. Writing that it could not save is lost then. Open the Apple menu, and choose __Force Quit…__ If CoreLive is in the list, click it, and click __Force Quit__.',
              '[Download CoreLive](/download), and drag it to the Applications folder again. If Finder asks, choose __Replace__.',
            ],
          },
          {
            group: 'No message',
            title: 'It is open, but it does not react',
            text: 'Wait a minute first. What CoreLive has not saved yet is lost when you go on.',
            steps: [
              'Open the Apple menu at the top left of the screen, and choose __Force Quit…__',
              'Choose CoreLive, and click __Force Quit__. If CoreLive is not in the list, restart your Mac.',
              'Open CoreLive again.',
            ],
          },
          {
            group: 'A message from macOS',
            title:
              '__“CoreLive” is an app downloaded from the Internet. Are you sure you want to open it?__',
            text: 'Click __Open__. macOS asks this once for each app that you download.',
            picture: 'macos-question',
          },
          {
            group: 'A message from macOS',
            title:
              '__“CoreLive” is damaged and can’t be opened. You should move it to the Trash.__',
            text: 'The file is not complete, or something changed it. Put the file that you downloaded into the Trash, and [download CoreLive again](/download). The message can also end with __You should eject the disk image.__',
          },
          {
            group: 'A message from macOS',
            title:
              '__“CoreLive” can’t be opened because it was not downloaded from the App Store.__',
            steps: [
              'Open __System Settings ▸ Privacy & Security__.',
              'Beside __Allow applications from__, choose __App Store & Known Developers__. In an older macOS, look for __downloaded from__, and choose __App Store and identified developers__.',
              'Open CoreLive again.',
            ],
          },
          {
            group: 'A message from macOS',
            title:
              '__You can’t open the application “CoreLive” because this application is not supported on this Mac.__',
            text: 'CoreLive needs a chip from Apple, and this Mac has one from Intel. [Look at your Mac](/help/requirements) to be sure.',
          },
          {
            group: 'A message from macOS',
            title:
              '__You can’t use this version of the application “CoreLive” with this version of macOS.__',
            text: 'CoreLive needs macOS 13 or later. Open the Apple menu, choose __System Preferences…__, and then __Software Update__.',
          },
          {
            group: 'A message from CoreLive',
            title: "“Couldn't open” and the name of a window",
            text: 'The window is LiveEditor or Settings. Click **Retry**. If the message comes back, click **Close**, and quit CoreLive with [[⌘Q]]. If it does not quit, open the Apple menu, choose __Force Quit…__, and end it there. After that, [download CoreLive](/download), and drag it to the Applications folder again.',
          },
          {
            group: 'A message from CoreLive',
            title: '“CoreLive failed to start”',
            text: 'Restart your Mac, and open CoreLive again. If the message comes back, [report it](/help/report-a-problem) with the text below this title.',
          },
          {
            group: 'A message from CoreLive',
            title: '“Your writing needs recovery”',
            text: 'CoreLive could not open the file with your notes. Nothing was deleted. [These are the steps](/help/needs-recovery).',
          },
        ],
        worked: 'You see the CoreLive window with your note.',
        stuck: [
          {
            sign: 'None of this helps?',
            text: 'Your writing is still on your Mac. [Make a copy of it](/help/copy-of-my-writing), and [tell us](/help/report-a-problem) what you see.',
          },
        ],
        notes: ['An older macOS can use other words for its messages.'],
        related: ['install', 'updates', 'bring-writing-back'],
        words:
          'opening slow crash frozen start freeze hang stuck react force quit open launch install damaged unsupported supported broken not working starting dmg internet intel crashed crashes',
      },
      {
        slug: 'window-is-gone',
        question: 'Where did my window go?',
        answer:
          'It is hidden, and your writing is saved. Your shortcut brings it back. If you never changed it, it is [[⌥ Space]].',
        ways: [
          {
            title: 'CoreLive is in the Dock',
            text: 'Click it.',
          },
          {
            title: 'The CoreLive icon is at the top right of the screen',
            text: 'Click it, and choose **Show or Hide LiveEditor**. LiveEditor is the name of the window you write in.',
            picture: 'menu-bar-icon',
          },
          {
            title: 'There is no icon at all',
            text: 'Open CoreLive again from the Applications folder. The window comes back.',
          },
          {
            title: 'It leaves each time you click another app',
            text: 'Turn off **Hide when switching apps** in **Settings ▸ LiveEditor**.',
          },
          {
            title: 'It stays behind on another desktop',
            text: 'Turn on **Show on all desktops** in the ⋯ menu at the top right of the window.',
          },
        ],
        worked:
          'The window is in front of the others, with your writing in it.',
        stuck: [
          {
            sign: 'You still see no window?',
            text: 'CoreLive may not be open at all: [What if CoreLive does not open?](/help/does-not-open)',
          },
        ],
        related: [
          'keep-the-window',
          'shortcut-does-nothing',
          'dock-and-menu-bar',
        ],
        words:
          'gone disappeared vanished lost hidden find missing invisible closed cannot see',
      },
      {
        slug: 'line-is-gone',
        question: 'Where did my line go?',
        answer:
          'Did you delete it just now? Then press [[⌘Z]] before anything else. A line that you finished is still in **Details**, at the top of the window.',
        ways: [
          {
            title: 'You deleted it a moment ago',
            text: 'Click in the note, and press [[⌘Z]]. After you finish a line or open another category, it no longer works.',
          },
          {
            title: 'You deleted it earlier',
            text: 'CoreLive keeps no old versions of a note. The line may still be in a copy: in a file that you saved, in one from [Export writing](/help/copy-of-my-writing), or in Time Machine. [Bring it back from a copy](/help/bring-writing-back).',
          },
          {
            title: 'It was finished',
            text: 'The switch **Clear finished lines** in **Settings ▸ LiveEditor** takes finished lines out of the note after a moment. Turn it off to keep them there. **Undo** in **Details** brings a line back.',
          },
          {
            title: 'It is in another category',
            text: 'Every category has its own note. Click the name of the category at the top left, and choose the other one.',
          },
          {
            title:
              'You opened a file again, and its text took the place of yours',
            text: 'CoreLive keeps your text.',
            steps: [
              'Click **Details** at the top of the window, and look under “Recovery copies”.',
              'Click **Restore writing**.',
              'Click **Restore writing** once more in the window that opens. Your text is then at the end of the note, below the text of the file.',
            ],
            picture: 'recovery-copies',
          },
        ],
        worked:
          'You see the line in its note, in **Details** or in **Your year**.',
        stuck: [
          {
            sign: 'You finished it on another Mac?',
            text: 'Look in [CoreLive Dashboard](/help/dashboard).',
          },
          {
            sign: 'It is nowhere?',
            text: 'Look for it in a copy: [How do I bring my writing back from a copy?](/help/bring-writing-back)',
          },
        ],
        related: ['clear-finished-lines', 'undo', 'find-a-line'],
        words:
          'get back lost my text restore recover deleted note disappeared gone lost missing deleted vanished empty line task note where cleared removed',
      },
      {
        slug: 'shortcut-does-nothing',
        question: 'Why does my shortcut do nothing?',
        answer:
          'CoreLive is not open, or another app uses the same keys. First open CoreLive, click another app, and try the shortcut again.',
        stepsTitle: 'Choose other keys',
        steps: [
          'If it still does nothing, press [[⌘,]] in CoreLive, and choose **Shortcuts & sound** on the left.',
          'Click the button beside **Shortcut**. If it says “Click to set”, the shortcut was off.',
          'Press other keys on your keyboard, for example [[⇧]], [[⌥]] and [[Space]] together.',
        ],
        ways: [
          {
            title: 'Your shortcut is one key alone, such as the right ⌥',
            text: 'It needs a permission. Open __System Settings__, go to __Privacy & Security__, and allow CoreLive under __Accessibility__ and __Input Monitoring__. Then choose the key again in CoreLive.',
          },
        ],
        worked:
          'You are in another app, press the keys, and the CoreLive window opens.',
        stuck: [
          {
            sign: 'Settings says “Another app uses” and the keys?',
            text: 'Your old keys stay then. Press others.',
          },
          {
            sign: 'The new keys do nothing either?',
            text: 'Another app may take them without saying so. Try others. If none works, [tell us](/help/report-a-problem).',
          },
        ],
        notes: [
          'Turn on **Start at login** in **Settings ▸ General**, and CoreLive opens each time you log in to your Mac.',
          '[[⌘/]] lists the keys you chose. It cannot tell whether another app uses them too.',
        ],
        picture: 'settings-shortcuts',
        related: [
          'open-from-any-app',
          'window-is-gone',
          'reference/mac-settings#shortcuts-sound-shortcut',
        ],
        words:
          'broken not working conflict permission accessibility hotkey keyboard',
      },
      {
        slug: 'enter-starts-a-new-line',
        question: 'Why does ⌘ return only make a new line?',
        answer:
          'The category is marked **For notes**, so no line is finished there. A file that you open gets such a category.',
        ways: [
          {
            title: 'Finish lines in another category',
            text: 'Choose one that is not marked **For notes**, in the menu at the top left. General is one, if you never changed it.',
          },
          {
            title: 'Finish lines in this category',
            steps: [
              'Open the menu at the top left, and choose **Manage categories…** there.',
              'Click the category, and turn off **For notes**.',
              'Click **Save**, and close the menu with [[esc]].',
              'Click in the line, and press [[⌘ Enter]].',
            ],
            picture: 'category-form',
          },
        ],
        worked:
          'You press [[⌘ Enter]], and the words of the line are crossed out. With **Clear finished lines** on, the line leaves the note.',
        stuck: [
          {
            sign: 'It still makes a new line?',
            text: 'Look at the name at the top left. You may be in another category.',
          },
        ],
        related: ['notes', 'finish-a-line', 'categories'],
        words: 'command return not working finish complete check off broken',
      },
      {
        slug: 'not-saved',
        question: 'What does “Not saved” mean?',
        answer:
          'CoreLive could not write your text to this Mac. The text is still in the window.',
        before:
          'Do not quit CoreLive yet. What is not saved is only in this window.',
        steps: [
          'Click **Not saved** at the top of the window. It is the **Details** button, which says this as long as something is not saved.',
          'Click **Retry**.',
          'If it still says **Not saved**, click **Copy writing**, and paste the text into another app. If you wrote in several categories, click **Copy unsaved categories** instead. It copies all of them.',
          'Check in __System Settings ▸ General ▸ Storage__ that your Mac has free space, and click **Retry** again.',
        ],
        worked:
          'The button no longer says **Not saved**, and **Details** says “Saved on this Mac”.',
        ways: [
          {
            title: '**Retry** does not help, and your Mac has free space',
            text: 'What is not saved is lost when you end CoreLive, so copy it first.',
            steps: [
              'Look whether the text of all your categories is in the other app.',
              'Open the Apple menu, and choose __Force Quit…__',
              'Choose CoreLive, and click __Force Quit__. It does not quit by itself while something is not saved.',
              'Restart your Mac, and open CoreLive again.',
            ],
          },
        ],
        notes: [
          'In Settings, “Not saved” beside **Daily lines** means only that you have not clicked **Save** there yet.',
          '**Copy writing** copies the open note. **Copy unsaved categories** copies all notes that are not saved, each with the name of its category.',
        ],
        picture: 'attention',
        explains: [
          'live-editor#when-your-writing-could-not-be-saved-or-opened-retry',
          'live-editor#when-your-writing-could-not-be-saved-or-opened-copy-writing',
          'live-editor#when-your-writing-could-not-be-saved-or-opened-copy-unsaved-categories',
        ],
        related: [
          'copy-of-my-writing',
          'needs-recovery',
          'where-is-my-writing',
        ],
        words: 'error lost text disk full space save failed problem attention',
      },
      {
        slug: 'needs-recovery',
        question: 'What does “Your writing needs recovery” mean?',
        answer:
          'CoreLive could not open the file with your notes. The file is still on your Mac, and nothing was deleted.',
        before:
          'Click **Export files** before you use a copy. **Preview recovery copy** stands first in the window, but it is step 3.',
        steps: [
          'Click **Retry**. It tries to open the original files once more, and changes nothing in them.',
          'If the message stays, click **Export files**, and save the file. Now you have everything as it is. If that does not work, click **Show old files**, and copy the folder `offline` to another place.',
          'Click **Preview recovery copy**. You see the newest good copy and its date. What you wrote after that date may be missing in it.',
          'If it is the right one, click **Use this copy**. The files that did not open stay on your Mac too.',
        ],
        worked:
          'You see your notes again. **Details** has your finished lines.',
        stuck: [
          {
            sign: 'You do not see **Preview recovery copy**?',
            text: 'CoreLive found no copy that it can open. Restart your Mac, and look once more. Then [open the notes of an earlier day](/help/older-notes) from Time Machine or from a copy of your own.',
          },
          {
            sign: 'You have no copy at all?',
            text: 'Keep the file from **Export files**, and [tell us](/help/report-a-problem). Do not add the file to your report, because everybody can read it there.',
          },
        ],
        notes: [
          '**Close** only hides the window, and changes nothing. **Show old files** shows the files in Finder.',
        ],
        picture: 'recovery',
        explains: [
          'live-editor#when-your-writing-could-not-be-saved-or-opened-export-files',
          'live-editor#when-your-writing-could-not-be-saved-or-opened-preview-recovery-copy',
          'live-editor#when-your-writing-could-not-be-saved-or-opened-use-this-copy',
        ],
        related: ['bring-writing-back', 'not-saved', 'where-is-my-writing'],
        words: 'corrupt damaged broken crash restore lost text data backup',
      },
      {
        slug: 'page-does-not-open',
        question: 'What if a page of the website does not open?',
        answer:
          'Press **Try again**. A failed page does not delete finished lines. If you just changed something, check it when the page is back.',
        ways: [
          {
            title: '“You are offline”',
            text: 'Your browser sees no network. Turn Wi-Fi on, or plug the cable in. The page then opens by itself. You can go on writing in CoreLive on your Mac meanwhile.',
          },
          {
            title: '“This page could not open”',
            text: 'One page failed. Press **Try again**. If it fails again, open another page, or close the tab and open the page in a new one. A private window shows whether an extension of your browser is the cause.',
          },
          {
            title: '“A part of this page did not arrive”',
            text: 'The connection broke off, or CoreLive got a new version while the page was open. Press **Try again**. It loads the page anew.',
          },
          {
            title: '“This website does not answer right now”',
            text: 'Your browser sees a network, and no answer comes. If other websites do not open either, check your connection. If they do, leave the page open. It opens by itself when the website answers.',
          },
          {
            title: '“This site could not open”',
            text: 'The frame of the website failed, so nothing else can be shown. Wait a few minutes, and press **Try again**. An extension of your browser can be the cause, and a private window shows whether it is.',
          },
          {
            title: '“There is no page at this address”',
            text: 'Look for a typing mistake in the address. Press the page that CoreLive suggests, or look for it with the search of the help.',
          },
          {
            title: '“This browser blocks sign-in”',
            text: 'CoreLive Dashboard needs cookies to know who you are. Allow cookies and site data for corelive.app in the settings of your browser, and load the page again.',
          },
        ],
        worked: 'You see the page that you wanted.',
        stuck: [
          {
            sign: 'It fails all day?',
            text: '[Tell us](/help/report-a-problem). The link **Report it on GitHub** on the failed page fills in what we need to find the cause.',
          },
        ],
        related: ['missing-in-dashboard', 'dashboard', 'report-a-problem'],
        words:
          'error 404 500 website browser loading blank white offline internet connection broken corelive.app dashboard error page',
      },
      {
        slug: 'missing-in-dashboard',
        question: 'Why is a finished line missing in CoreLive Dashboard?',
        answer:
          'It is still waiting on your Mac, or this Mac is not connected with your account. Nothing is lost.',
        ways: [
          {
            title: 'You see “Sign in” in Settings ▸ Account',
            text: 'This Mac is not connected. Click **Sign in**, and then **Connect this Mac**. [These are the steps](/help/account). If this Mac was connected before, it connects again by itself.',
          },
          {
            title: '**Details** says that a line needs your decision',
            terms: [
              {
                name: '“Its category was deleted. Choose where to keep it.”',
                text: 'Click **Choose category**, and choose another one.',
              },
              {
                name: '“CoreLive Dashboard did not accept its time. Check the date and time.”',
                text: 'Click **Correct time**, and enter when you finished the line. It cannot be in the future.',
              },
              {
                name: '“It was changed here and on CoreLive Dashboard. Choose the version to keep.”',
                text: 'Click **Compare versions**. You see both, and keep one.',
              },
              {
                name: '“An earlier change has to arrive first. Retry the sync.”',
                text: 'Click **Retry sync**.',
              },
            ],
          },
          {
            title: '**Details** says “Your session ended”',
            text: 'Click **Sign in** there. After that, CoreLive sends the lines that wait.',
          },
          {
            title: 'You signed in with another account',
            text: 'A Mac belongs to the first account that you connect it with, and sends nothing to another one while that account exists. Click **Sign out** in **Settings ▸ Account**, and sign out of CoreLive Dashboard in your browser too. Then sign in with the first one.',
          },
          {
            title: 'Settings ▸ Account says that the account was deleted',
            text: 'Your finished lines are still on this Mac. Click **Sign in** there, sign in with another account, and click **Connect this Mac**. Then a copy of every line that has its text here goes to that account.',
          },
          {
            title: 'Settings ▸ Account says “1 change needs a look”',
            text: 'A change to a category did not reach your account. If the category is new, its lines wait for it. Click “1 change needs a look”. You see what happened, and most changes have a button there.',
            picture: 'settings-sync-details',
          },
          {
            title: 'Settings ▸ Account says that lines wait',
            text: 'They go to your account when you are online. The page also says when CoreLive last checked. If they still wait, click **Details**, because a line may need your decision. If none does, restart CoreLive. If they wait after that too, [tell us](/help/report-a-problem).',
          },
        ],
        worked:
          'Settings ▸ Account says “Up to date”, or that your lines are on CoreLive Dashboard.',
        explains: [
          'live-editor#when-a-finished-line-needs-you-sign-in',
          'live-editor#when-a-finished-line-needs-you-retry-sync',
        ],
        related: ['account', 'dashboard', 'line-is-gone'],
        words: 'sync upload not showing offline waiting pending conflict send',
      },
      {
        slug: 'chrome-does-not-add',
        question: 'Why can’t Chrome add the page?',
        answer:
          'The small window of the extension says why. Look for its message here.',
        ways: [
          {
            title: '“Open CoreLive and try again.”',
            text: 'CoreLive could not start in time. Open it. Then close the small window, and click the CoreLive button in the toolbar of Chrome again.',
          },
          {
            title:
              '“Turn on “Chrome extension” in the settings of CoreLive for Mac.”',
            text: 'The switch **Chrome extension** is off. It is in **Settings ▸ Connections**. An older CoreLive has it in another section, so [get the newest version](/help/updates). Turn it on, close the small window, and click the CoreLive button in the toolbar again. If you do not have CoreLive yet, [download it](/download).',
          },
          {
            title: '“Update CoreLive for Mac, then try again.”',
            text: 'Your CoreLive is older than the extension. Open **Settings ▸ General**, and click **Check for updates**. After the update, click the CoreLive button in the toolbar again.',
          },
          {
            title: '“Open a web page first.”',
            text: 'You are on a page of Chrome itself, such as its settings. Go to a page of a website.',
          },
          {
            title: '“This category is gone. Choose another one.”',
            text: 'The category was deleted in CoreLive. Choose another one from the list.',
          },
          {
            title:
              '“CoreLive did not answer. Press again; the page is added only once.”',
            text: 'Click **Add to finished** again.',
          },
          {
            title:
              '“CoreLive could not list your categories. Try again.” or “CoreLive could not add this page.”',
            text: 'Close the small window, and click the CoreLive button in the toolbar again.',
          },
        ],
        worked:
          'The small window says “Added to” with the name of the category, and closes.',
        related: [
          'chrome',
          'reference/mac-settings#connections-chrome-extension',
        ],
        words:
          'extension error browser not working open web page first turn on gone answer',
      },
      {
        slug: 'agent-does-not-connect',
        question: 'Why does my AI agent not find CoreLive?',
        answer:
          'Open Settings with [[⌘,]] or in the ⋯ menu, choose **Connections**, and read the line below the name of your agent. It says what is wrong.',
        ways: [
          {
            group: 'Below the name of the agent',
            title: '“Connected”',
            text: 'An agent looks for CoreLive only when a session begins. A session is one conversation with the agent. End the open one, and start a new one. Gemini CLI also needs a folder that you trust.',
          },
          {
            group: 'Below the name of the agent',
            title: '“Not connected”',
            steps: [
              'Click **Connect** beside the agent.',
              'If the agent refuses or does not answer in time, CoreLive shows a command. Click **Copy** beside it.',
              'Open the app Terminal, paste the command, and press [[Enter]]. There you see whether it works, or why the agent refused.',
            ],
          },
          {
            group: 'Below the name of the agent',
            title: '“Not installed”',
            text: 'CoreLive did not find the agent on this Mac. Click **Install page**, and install it. Then go back to CoreLive, and open Settings again with [[⌘,]]. CoreLive looks again. If it still says “Not installed”, quit CoreLive, and open it once more. After that, you can [add CoreLive by hand](/help/ai-agents#any-other-agent).',
          },
          {
            group: 'Below the name of the agent',
            title:
              '“Connected to another copy of CoreLive”, or “has something else under the name corelive”',
            text: 'The entry of the agent does not fit the CoreLive that is open. Click **Connect again**. This CoreLive then takes the place of the other entry.',
          },
          {
            group: 'Below the name of the agent',
            title: '“did not say whether it is connected”',
            text: 'Close Settings, and open it again with [[⌘,]]. CoreLive asks the agent each time.',
          },
          {
            group: 'Below the name of the agent',
            title: '“CoreLive cannot read” and the name of a file',
            text: 'This file holds the settings of the agent. It may have a mistake in it, for example a missing comma or bracket. Make a copy of the file, and correct it in the editor that you use for code. Then go back to CoreLive, and open Settings again with [[⌘,]]. CoreLive reads the file each time.',
          },
          {
            group: 'Below the name of the agent',
            title:
              '“Your login shell did not answer”, after you clicked a button',
            text: 'Nothing was changed. Click the button of the agent again. If a command is there too, you can also run it in Terminal. If **Connect** never works, [add CoreLive by hand](/help/ai-agents#any-other-agent). If **Disconnect** or **Connect again** never works, open the settings file of the agent, and look at the entry `corelive`. Delete it if it starts CoreLive.',
          },
          {
            group: 'Above the list',
            title:
              '“CoreLive is not in your Applications folder yet”, or “This is not the CoreLive in your Applications folder”',
            text: 'Click **Move to Applications**. CoreLive moves there, and opens again. Then open **Settings ▸ Connections** once more, and connect the agent.',
          },
          {
            group: 'Above the list',
            title:
              '“Your login shell did not answer” or “CoreLive could not look for agents”',
            text: 'CoreLive could not find out which programs your Mac has. Close Settings, and open it again with [[⌘,]]. If the message stays, quit CoreLive, and open it once more.',
          },
          {
            group: 'Not in the list',
            title: 'You use another agent, such as Cursor',
            steps: [
              'Open **Settings ▸ Connections**. If you see **Move to Applications** above the list, click it. CoreLive opens again, and you open this page of Settings once more. Then go to its end. There is a command below “Another agent”.',
              'Click **Copy** beside the command.',
              'Compare it with the command for CoreLive in the settings of your agent. If they differ, paste the one from CoreLive there.',
              'Restart the agent.',
            ],
          },
        ],
        worked: 'You ask the agent what you finished today, and it knows.',
        stuck: [
          {
            sign: 'You do not see **Connections** in Settings?',
            text: 'Your CoreLive is older: [get the newest version](/help/updates).',
          },
        ],
        notes: [
          'CoreLive does not have to be open. It starts by itself in the background when the agent needs it.',
        ],
        picture: 'settings-agent-states',
        explains: [
          'mac-settings#connections-connect-again',
          'mac-settings#connections-install-page',
        ],
        related: ['ai-agents', 'cursor', 'reference/agent-tools'],
        words:
          'error not working server failed connection mcp claude codex cursor gemini antigravity devin session terminal',
      },
      {
        slug: 'report-a-problem',
        question: 'How do I report a problem?',
        answer:
          'Write a report on GitHub, the website where the code of CoreLive is. You need a free GitHub account for that.',
        before:
          'Everybody can read your report. Leave your email address and private writing out of the text and out of pictures.',
        stepsTitle: 'Write a report',
        steps: [
          `Look through [the list](${REPOSITORY_URL}/issues) of reports. **Help ▸ Report Issue** in CoreLive opens it too. If your problem is there already, add what you saw.`,
          `If not, [start a new report](${NEW_REPORT_URL}). It has the questions in it already: what you did, what happened, and what you expected.`,
          'Add the version of CoreLive. It is in **Settings ▸ General**. If CoreLive does not open, click it once in the Applications folder, and choose __File ▸ Get Info__ in Finder.',
          'Give the report a title, and send it.',
        ],
        worked:
          'Your report has a number. GitHub tells you when somebody answers.',
        stuck: [
          {
            sign: 'GitHub asks you to sign in?',
            text: 'Do that first. The report with its questions opens after it.',
          },
        ],
        ways: [
          {
            title: 'Sign up with Google or Apple',
            text: 'You have no GitHub account yet? GitHub can make one from your account at Google or Apple. Choose it on [the page for a new account](https://github.com/signup).',
          },
          {
            title: 'You do not want a GitHub account',
            text: `Then you can read, but not write to us. CoreLive has no email address for help and no form yet. Without an account, you see [all reports](${REPOSITORY_URL}/issues) and [what each version repaired](${ALL_RELEASES_URL}). When your problem is repaired, [get the newest version](/help/updates).`,
          },
          {
            title: 'You are afraid for your writing',
            text: 'Do not wait for an answer. [Save what is only in the window](/help/not-saved), or [bring your writing back from a copy](/help/bring-writing-back).',
          },
          {
            title: 'You found a security problem',
            text: `Do not write it into the public list. [Report it in private](${REPOSITORY_URL}/security/advisories/new). Only the makers of CoreLive can read it there. You need a GitHub account for that too.`,
          },
        ],
        explains: ['menus#help-report-issue'],
        related: ['updates', 'does-not-open', 'line-is-gone'],
        words:
          'contact support email bug feedback idea wish request github issue question human help mail security',
      },
    ],
  },
  {
    title: 'Categories and notes',
    articles: [
      {
        slug: 'categories',
        question: 'How do I sort lines into categories?',
        answer:
          'Every category has its own note. Choose one in the menu at the top left, and write there.',
        steps: [
          'Click the name of the category at the top left. If you have made none yet, it is General.',
          {
            text: 'Choose **New category…**, and give it a name and a color.',
            picture: 'categories',
          },
          {
            text: 'Click **Create**. The menu closes, and the empty note of the new category is open.',
            picture: 'new-category',
          },
        ],
        worked: 'The name at the top left is the one of your new category.',
        stuck: [
          {
            sign: 'The form is still open?',
            text: 'Read the message in it. The name may be taken already, or longer than 30 characters.',
          },
        ],
        ways: [
          {
            title: 'Move a line',
            text: 'A finished line: click **Details**, and **Change category** beside it. Its words stay in the old note. An open line: select it, and copy it with [[⌘C]]. Open the other note, click where the line should stand, and paste it with [[⌘V]]. Then delete it in the first note.',
          },
          {
            title: 'Rename a category',
            text: 'Choose **Manage categories…** in the menu at the top left, and click the category. Change its name, and click **Save**. General keeps its name.',
          },
          {
            title: 'Delete a category',
            text: 'Choose **Manage categories…**, and click the category. When you delete it, you choose which category gets its writing. General cannot be deleted. In **Settings ▸ Categories** the same form stands below the category, and **Undo** brings a deleted one back until you go on.',
          },
          {
            title: 'Put one category into another',
            text: 'To put Garden into Home, choose **Manage categories…**, and click Garden. Under **Inside**, choose Home, and click **Save**. A new category has **Inside** too. There are two levels. General, and a category with others in it, cannot go into another one.',
          },
        ],
        explains: [
          'live-editor#around-your-writing-the-name-of-the-category',
          'live-editor#the-category-menu-new-category',
          'live-editor#the-category-menu-manage-categories',
          'mac-settings#categories-new-category',
        ],
        related: ['notes', 'daily-lines', 'reference/live-editor'],
        words:
          'category project list folder tag group organize label color subcategory delete rename move line',
      },
      {
        slug: 'notes',
        question: 'How do I write notes that are not tasks?',
        answer:
          'Mark a category **For notes**. There, [[⌘ Enter]] starts a new line, and no line is finished.',
        steps: [
          'Click the name of the category at the top left, and choose **New category…** there.',
          'Give it a name, and turn on **For notes**.',
          'Click **Create**.',
        ],
        ways: [
          {
            title: 'A category that you have already',
            text: 'Choose **Manage categories…** in the same menu, and click the category. Turn on **For notes**, click **Save**, and close the menu with [[esc]].',
          },
          {
            title: 'Headings, bold words and links',
            text: 'Write `# Title` for a heading, `**bold**` for bold words, and `[name](address)` for a link. These signs are called Markdown. CoreLive draws headings and bold words heavier, and underlines links. Your signs stay in the text.',
            picture: 'notes',
          },
        ],
        worked: 'You press [[⌘ Enter]] in the note, and a new line starts.',
        stuck: [
          {
            sign: 'The line is finished instead?',
            text: '**For notes** is off. Turn it on with **Manage categories…** in the same menu.',
          },
        ],
        picture: 'notes-form',
        explains: [
          'mac-settings#categories-for-notes',
          'live-editor#the-form-of-a-category-for-notes',
        ],
        related: ['categories', 'files', 'enter-starts-a-new-line'],
        words: 'markdown writing journal text heading meeting ideas free',
      },
      {
        slug: 'daily-lines',
        question: 'How do I get the same lines every day?',
        answer:
          'Write them into **Settings ▸ Daily lines**. CoreLive adds them to a note once a day.',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **Daily lines** on the left.',
          'Write one line in each row of **Daily lines**.',
          'Choose the category under **Add to**.',
          'Click **Save**. The lines for today are in the note at once.',
        ],
        worked: 'The lines are at the end of the note of that category.',
        stuck: [
          {
            sign: 'A line is not at the end?',
            text: 'Look higher up in the note. A line that is still open from another day is not added a second time.',
          },
        ],
        notes: [
          'The lines come at midnight, at the end of the note. If CoreLive is closed, they come when you open it.',
          `There is room for ${DAILY_LINES_MAX} lines. To stop, empty the list and click **Save**.`,
        ],
        picture: 'settings-daily-lines',
        explains: [
          'mac-settings#daily-lines-daily-lines',
          'mac-settings#daily-lines-add-to',
        ],
        related: [
          'categories',
          'finish-a-line',
          'reference/mac-settings#daily-lines-daily-lines',
        ],
        words: 'repeat recurring routine habit template every morning daily',
      },
    ],
  },
  {
    title: 'Window and look',
    articles: [
      {
        slug: 'open-from-any-app',
        question: 'How do I open CoreLive from any app?',
        answer:
          'Press [[⌥ Space]] while CoreLive is open. Press it again, and the window hides.',
        stepsTitle: 'Use other keys',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **Shortcuts & sound** on the left.',
          'Click the button beside **Shortcut**.',
          'Press the new keys on your keyboard. [[esc]] cancels, and [[delete]] turns the shortcut off. Settings calls that key Backspace.',
        ],
        worked:
          'You are in another app, press the keys, and the CoreLive window opens.',
        stuck: [
          {
            sign: 'Nothing happens?',
            text: 'Another app may use the same keys: [Why does my shortcut do nothing?](/help/shortcut-does-nothing)',
          },
        ],
        notes: [
          '**Second shortcut** adds more keys for the same window.',
          'One of the keys [[⌃]], [[⌥]], [[⇧]] and [[⌘]] alone works too, such as the right [[⌥]]. macOS then asks for permission, because CoreLive has to notice that key in other apps. After you allow it, choose the key again.',
          '[[⌘/]] lists the keys you chose, and those of the menus.',
        ],
        picture: 'settings-shortcuts',
        explains: [
          'mac-settings#shortcuts-sound-shortcut',
          'mac-settings#shortcuts-sound-second-shortcut',
          'menus#menu-bar-icon-show-or-hide-liveeditor',
        ],
        related: ['shortcut-does-nothing', 'keep-the-window', 'reference/keys'],
        words: 'shortcut hotkey keyboard global toggle quick change keys',
      },
      {
        slug: 'keep-the-window',
        question: 'How do I keep the window where I need it?',
        answer:
          'There is a switch for each way: on top of other apps, on every desktop, or gone when you leave.',
        ways: [
          {
            title: 'Above the windows of other apps',
            text: 'LiveEditor is the name of the window you write in.',
            steps: [
              'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **LiveEditor** on the left.',
              'Turn on **Keep on top**.',
            ],
            picture: 'settings-window',
          },
          {
            title: 'On every desktop',
            steps: [
              'Click ⋯ at the top right of the window.',
              'Turn on **Show on all desktops**.',
            ],
            picture: 'window-options',
          },
          {
            title: 'Hide it when you click another app',
            text: 'Turn on **Hide when switching apps** in **Settings ▸ LiveEditor**. It comes back when you return to CoreLive, for example with your shortcut.',
          },
          {
            title: 'See what is behind it',
            text: 'Move the slider **Window opacity** in the ⋯ menu.',
          },
          {
            title: 'In another place or size',
            text: 'Drag the window by the empty space at its top. Drag an edge to change its size. CoreLive remembers both.',
          },
        ],
        worked:
          'You click another app or go to another desktop, and the window does what you chose.',
        stuck: [
          {
            sign: 'You do not see the window at all?',
            text: '[Where did my window go?](/help/window-is-gone)',
          },
        ],
        explains: [
          'mac-settings#liveeditor-keep-on-top',
          'mac-settings#liveeditor-show-on-all-desktops',
          'mac-settings#liveeditor-hide-when-switching-apps',
          'mac-settings#appearance-window-opacity',
          'live-editor#around-your-writing-options-and-help',
          'live-editor#the-menu-show-on-all-desktops',
          'live-editor#the-menu-window-opacity',
        ],
        related: [
          'open-from-any-app',
          'window-is-gone',
          'dock-and-menu-bar',
          'theme-and-text',
          'reference/mac-settings#liveeditor-keep-on-top',
        ],
        words:
          'pin float always on top front spaces desktop transparent opacity move resize',
      },
      {
        slug: 'dock-and-menu-bar',
        question: 'How do I hide the CoreLive icon?',
        answer:
          'There are two icons, one in the Dock and a small one at the top right of the screen. **Settings ▸ General** has a switch for each.',
        before:
          'Try your shortcut before you hide both icons. Without them, it is the quickest way back to the window.',
        stepsTitle: 'Hide an icon',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **General** on the left.',
          'To hide the icon in the Dock, turn off **Show in Dock**. The menus of CoreLive at the top of the screen are gone then too.',
          'To hide the small icon at the top right of the screen, turn off **Show in menu bar**.',
        ],
        ways: [
          {
            title: 'Bring an icon back',
            text: 'Open CoreLive with your shortcut or from the Applications folder. Choose **Settings…** in the ⋯ menu at the top right of the window, and change the same switch.',
          },
        ],
        worked: 'The icon is gone, and your shortcut still opens CoreLive.',
        stuck: [
          {
            sign: 'You do not find CoreLive any more?',
            text: '[Where did my window go?](/help/window-is-gone)',
          },
        ],
        notes: [
          'Without both icons, CoreLive keeps running, and your shortcut still opens it.',
          '**Start at login** is in the same place. It opens CoreLive when you log in to your Mac.',
        ],
        picture: 'settings-application',
        explains: [
          'mac-settings#general-show-in-dock',
          'mac-settings#general-show-in-menu-bar',
        ],
        related: [
          'open-from-any-app',
          'window-is-gone',
          'reference/mac-settings#general-show-in-dock',
        ],
        words: 'dock menu bar tray remove launch at startup start login boot',
      },
      {
        slug: 'theme-and-text',
        question: 'How do I change the colors and the text?',
        answer:
          'All of it is in **Settings ▸ Appearance**: the colors, the font, its size and the color of your writing.',
        stepsTitle: 'Change the colors of all windows',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **Appearance** on the left.',
          'Beside **Palette**, choose one of the seven.',
          'Beside **Mode**, choose **Light**, **Dark** or **System**. System follows your Mac, with every palette.',
        ],
        ways: [
          {
            title: 'Change only your writing',
            steps: [
              'Stay in **Appearance**, below the palettes.',
              'Choose a **Font**.',
              'Move the slider **Font size**.',
              'Choose a **Text color**.',
            ],
            picture: 'settings-text',
          },
          {
            title: 'Reset to the default look',
            text: 'Choose **Default** beside **Palette**, and then **System** beside **Mode**. For your writing, click **Reset** beside the name of each changed setting. If you do not see it, your text has the default look already.',
          },
        ],
        worked:
          'You see the change at once. Mode and palette change all windows. Font, size and text color change only your writing.',
        stuck: [
          {
            sign: 'CoreLive says that your color is hard to read?',
            text: 'A **Custom** color is the same in light and in dark. Choose **Default** or **Soft**, which fit both.',
          },
          {
            sign: 'CoreLive Dashboard looks as before?',
            text: 'It has its own theme. You change it in the browser.',
          },
        ],
        picture: 'settings-appearance',
        explains: [
          'mac-settings#appearance-mode',
          'mac-settings#appearance-palette',
          'mac-settings#appearance-font',
          'mac-settings#appearance-font-size',
          'mac-settings#appearance-text-color',
        ],
        related: [
          'reference/mac-settings#appearance-palette',
          'reference/dashboard#settings-palette',
          'keep-the-window',
        ],
        words:
          'dark mode light theme palette font size bigger appearance design',
      },
      {
        slug: 'sound',
        question: 'How do I turn off the sound?',
        answer:
          'Turn off **Sound when LiveEditor opens** in **Settings ▸ Shortcuts & sound**.',
        stepsTitle: 'Turn it off',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **Shortcuts & sound** on the left.',
          'Turn off **Sound when LiveEditor opens**.',
        ],
        ways: [
          {
            title: 'Keep a sound, but another one',
            text: 'Choose one of the ten under **Which sound**, and click **Preview** to hear it.',
          },
        ],
        worked: 'The window opens without a sound.',
        stuck: [
          {
            sign: 'You still hear a sound?',
            text: 'If it comes when the window opens, look at the switch again. Any other sound is from macOS, for example with a notification.',
          },
        ],
        notes: [
          'LiveEditor is the name of the window you write in.',
          'It is the only sound of CoreLive itself. Finishing a line is silent.',
        ],
        picture: 'settings-sound',
        explains: [
          'mac-settings#shortcuts-sound-sound-when-liveeditor-opens',
          'mac-settings#shortcuts-sound-which-sound',
        ],
        related: [
          'open-from-any-app',
          'reference/mac-settings#shortcuts-sound-which-sound',
        ],
        words: 'mute silent noise audio keyboard click volume',
      },
    ],
  },
  {
    title: 'Files and safety',
    articles: [
      {
        slug: 'files',
        question: 'How do I open and save text files?',
        answer:
          'Press [[⌘O]] to open a text file as a note, and [[⌘S]] to write the note to its file.',
        steps: [
          'Press [[⌘O]], and choose a text file, such as `.md` or `.txt`. It opens as a note, in a new category with the name of the file.',
          'Write as always, for example: Rain jacket. CoreLive saves the note on your Mac while you type. Here, [[⌘ Enter]] only makes a new line, and no line is finished.',
          'Press [[⌘S]] to write it to the file too. The line at the bottom starts with “Saved on this Mac”, and says whether the file has your newest text.',
        ],
        ways: [
          {
            title: 'Another app changed the file, and you press ⌘S',
            text: 'CoreLive asks before it writes. **Replace the File** writes your text over the file. **Load the File** takes the text of the file, and yours stays in **Details**, under “Recovery copies”.',
          },
          {
            title: 'You want the new text of a file that another app changed',
            text: 'CoreLive does not notice the change by itself. Open the file again with [[⌘O]]. If your note changed too, CoreLive asks: **Load the File** or **Keep My Text**.',
          },
        ],
        worked: 'Another app shows your text when you open the file there.',
        stuck: [
          {
            sign: 'The file does not open?',
            text: 'It is not a plain text file, but for example a picture, a PDF or a Word file. Or it has more than 51,000 characters.',
          },
          {
            sign: 'It is plain text, and it still does not open?',
            text: 'An old program may have saved it in an unusual format. Open it there, and save it as UTF-8, which is the usual one today.',
          },
        ],
        notes: [
          'The new category is marked **For notes**. To finish lines in it, [turn off For notes](/help/enter-starts-a-new-line).',
          'In the file, a finished line has `- [x]` in front of it.',
          'A note without a file gets one with [[⌘S]]. CoreLive asks where to save it.',
        ],
        picture: 'file',
        explains: [
          'menus#file-open-file',
          'menus#file-save-to-file',
          'menus#file-save-to-file-as',
        ],
        related: ['where-is-my-writing', 'copy-of-my-writing', 'notes'],
        words: 'txt md markdown document import export',
      },
      {
        slug: 'where-is-my-writing',
        question: 'Where is my writing?',
        answer:
          'Your notes are in files on your Mac. With an account, your finished lines and the names of your categories are also in CoreLive Dashboard.',
        before:
          'Look at the files, but do not change them. With a mistake in one of them, CoreLive cannot open your notes.',
        stepsTitle: 'Open the folder',
        steps: [
          'In Finder, open the __Go__ menu, and choose __Go to Folder…__',
          {
            text: 'Paste this, and press [[Enter]].',
            copy: [{ what: 'the folder', text: WRITING_FOLDER }],
          },
        ],
        worked: 'Finder shows the folder with your writing.',
        stuck: [FOLDER_IS_MISSING],
        notes: [
          '[Make a copy of all your writing](/help/copy-of-my-writing), or [save one note as a file](/help/files).',
          'Time Machine copies this folder with the rest of your Mac. [Bring your writing back from there](/help/bring-writing-back).',
          'The text of your notes stays on your Mac, unless you export it or connect an AI agent that reads it.',
        ],
        picture: 'folder-inside',
        related: ['copy-of-my-writing', 'new-mac', 'account'],
        words:
          'security safe notes folder location path storage private privacy data library cloud local safe autosave',
      },
      {
        slug: 'copy-of-my-writing',
        question: 'How do I make a copy of all my writing?',
        answer:
          'All your writing is in one folder, which is named `offline`. Copy it, and CoreLive can open the copy again. For other programs, **Export writing** in **Details** makes one file with all of your text.',
        ways: [
          {
            title: 'A copy that CoreLive can open again',
            steps: COPY_STEPS,
            worked:
              'The folder is in the other place, and it is still here too.',
            picture: 'folder',
          },
          {
            title: 'Export everything to one file',
            text: 'CoreLive cannot bring your notes back from this file. It is in JSON, a common form for data.',
            steps: [
              'Click **Details** at the top of the window, and go to the end of the page.',
              'Click **Export writing**, and choose where to save the file.',
            ],
            worked: 'The file is in the place that you chose.',
            picture: 'export',
          },
          {
            title: 'One note as a text file',
            text: 'Open the note, and choose **File ▸ Save to File As…** in the menu bar. After that, [[⌘S]] writes to this file.',
          },
          {
            title: 'Copies that your Mac makes by itself',
            text: 'Turn on Time Machine in __System Settings ▸ General ▸ Time Machine__. It copies the folder `offline` with the rest of your Mac.',
          },
        ],
        stuck: [FOLDER_IS_MISSING],
        notes: [
          '[Bring your writing back from a copy](/help/bring-writing-back).',
        ],
        explains: ['live-editor#details-export-writing'],
        related: ['bring-writing-back', 'new-mac', 'files'],
        words: 'backup export back up json save download archive',
      },
      {
        slug: 'bring-writing-back',
        question: 'How do I bring my writing back from a copy?',
        answer:
          'Choose the copy that you have. None of these ways deletes what is in CoreLive now. [[⌘Z]] helps only right after you delete a text. Later, you need a copy.',
        ways: [
          {
            title: 'It was a finished line',
            text: 'You need no copy. Click **Details**, and **Undo** beside the line. [More about Undo](/help/undo)',
          },
          {
            title: 'A file or another version took its place',
            text: 'CoreLive keeps your text when you choose **Load the File**, and when you choose between two versions of a finished line.',
            steps: [
              'Click **Details** at the top of the window, and look for “Recovery copies” above your finished lines. If it is not there, CoreLive kept nothing, or you restored it already.',
              'Click **Restore writing** below the text.',
              'Choose a category, and click **Restore writing** once more.',
            ],
            worked:
              'Your text is at the end of the note of that category, below what was there.',
            picture: 'recovery-copies',
          },
          {
            title: 'You saved the note as a text file',
            text: 'Do not press [[⌘S]] in CoreLive now, because that writes the note over the file.',
            steps: [
              'In Finder, open the file in a text editor, such as TextEdit.',
              'Copy what is missing, and paste it into your note.',
            ],
          },
          {
            title: 'You have Time Machine, or a copy of the folder `offline`',
            text: 'You can look at the notes of an earlier day, copy what is missing, and go back to your newest notes. [These are the steps](/help/older-notes).',
          },
          {
            title: 'CoreLive says “Your writing needs recovery”',
            text: '[Use the copy that CoreLive offers](/help/needs-recovery) first. If it offers none, [open the notes of an earlier day](/help/older-notes).',
          },
          {
            title: 'You have a file from **Export writing**',
            text: 'CoreLive cannot open this file as notes. A text editor shows you the text in it. A file from **Export files** has the same name, but you cannot read the text in it. Keep that one, because it holds the files as they are.',
            steps: [
              'In Finder, hold [[⌃]], and click the file. Choose __Open With__, and then __TextEdit__.',
              'Search for a word of your text. Your lines stand between quotation marks, with other signs for programs around them. If a line has a quotation mark in it, there is a `\\` in front of that.',
              'Copy the line without those signs, and paste it into your note.',
            ],
            worked: 'The line is in your note again.',
          },
        ],
        stuck: [
          {
            sign: 'You have no copy at all?',
            text: 'CoreLive cannot bring back a text that you deleted earlier, because it keeps no older versions of a note. [Make a copy](/help/copy-of-my-writing) for the next time.',
          },
        ],
        explains: ['live-editor#details-restore-writing'],
        related: ['line-is-gone', 'older-notes', 'copy-of-my-writing'],
        words:
          'restore backup recover recovery lost get back deleted earlier export import json folder offline revert undelete',
      },
      {
        slug: 'older-notes',
        question: 'How do I open my notes of an earlier day?',
        answer:
          'Put an older copy of the folder named `offline` in its place, copy what is missing, and put the newest one back. No step deletes a folder.',
        before:
          'You need Time Machine, or [a copy of the folder](/help/copy-of-my-writing) that you made. If you connected an AI agent, end its sessions first, because it can open CoreLive while you work.',
        stepsTitle: 'Look at the older notes',
        steps: [
          'Quit CoreLive with [[⌘Q]].',
          {
            text: 'In Finder, open the __Go__ menu, choose __Go to Folder…__, paste this, and press [[Enter]].',
            copy: [
              {
                what: 'the folder',
                text: '~/Library/Application Support/CoreLive/',
              },
            ],
          },
          'Rename the folder `offline` to `newest notes`. It holds all that you have now. If a folder `newest notes` is there already, you did not finish the last time, so [go back to your newest notes](/help/older-notes#go-back-to-your-newest-notes) first.',
          {
            text: 'Open Time Machine while this window is in front. Go back to a day when your writing was there, click `offline`, and click __Restore__. If you have a copy of your own, hold [[⌥]] and drag it into this window instead.',
            picture: 'folder-older-notes',
          },
          'If you use an account, take your Mac off the internet, so that CoreLive sends nothing from the older notes.',
          'Open CoreLive. Copy what is missing, and paste it into another app, such as TextEdit.',
        ],
        worked:
          'You see the notes of that day. If you use **Daily lines**, the ones for today are there too.',
        stuck: [
          {
            sign: 'The notes are empty?',
            text: 'Look at the folder `CoreLive` in Finder. If the older folder has another name there, such as `offline copy`, CoreLive made a new `offline`. Quit CoreLive, rename the new one to `empty notes`, and rename the older folder to `offline`.',
          },
        ],
        ways: [
          {
            title: 'Go back to your newest notes',
            text: 'You can do this at any time, also after half of the steps above.',
            steps: [
              'Quit CoreLive.',
              {
                text: 'In Finder, go to the same folder again. If no folder `newest notes` is there, your newest notes are in place already, and you are done.',
                copy: [
                  {
                    what: 'the folder again',
                    text: '~/Library/Application Support/CoreLive/',
                  },
                ],
              },
              'Rename `offline` to `older notes`, or to another name if there is one already. If there is no `offline`, go on with the next step.',
              'Rename `newest notes` to `offline`.',
              'Go online again, open CoreLive, and paste your text into a note.',
            ],
            worked:
              'You see your newest notes, and the text from the older ones is in them again.',
          },
          {
            title: 'What each folder holds',
            terms: [
              {
                name: '`offline`',
                text: 'The notes that you see in CoreLive. It opens no folder with another name.',
              },
              {
                name: '`newest notes`',
                text: 'Your newest notes, while you look at older ones. Never delete it.',
              },
              {
                name: '`older notes`',
                text: 'The older notes, after you are done. CoreLive does not use it.',
              },
              {
                name: '`empty notes`',
                text: 'A folder that CoreLive made new, because no `offline` was there. Keep it until you have all that you need.',
              },
            ],
          },
          {
            title: 'Your newest notes do not open at all',
            text: 'Then stay with the older ones, and go online again. CoreLive goes on from them, also with your account. Lines that you finished after that day are only in CoreLive Dashboard then, and **Details** may ask you to decide about some lines. Rename `newest notes` to `damaged notes`, and keep it. It has the writing that did not open.',
          },
        ],
        related: [
          'bring-writing-back',
          'needs-recovery',
          'where-is-my-writing',
        ],
        words:
          'time machine history version previous yesterday restore backup folder offline',
      },
      {
        slug: 'new-mac',
        question: 'How do I move CoreLive to a new Mac?',
        answer:
          'Migration Assistant of macOS brings your writing with the rest. To move only CoreLive, copy one folder.',
        before:
          'The folder from the old Mac takes the place of the one on the new Mac. CoreLive then no longer shows what you wrote or finished on the new Mac. If you wrote notes there, save each one with **File ▸ Save to File As…** first, and open them again later with [[⌘O]].',
        ways: [
          {
            title: 'On the old Mac',
            steps: [
              'Quit CoreLive with [[⌘Q]].',
              {
                text: 'In Finder, open the __Go__ menu, choose __Go to Folder…__, paste this, and press [[Enter]].',
                copy: [
                  {
                    what: 'the folder',
                    text: '~/Library/Application Support/CoreLive/',
                  },
                ],
              },
              'Copy the folder `offline` to a USB stick, or send it with AirDrop. It holds your writing.',
            ],
            picture: 'folder',
          },
          {
            title: 'On the new Mac',
            steps: [
              'Install CoreLive and open it once. Then quit it with [[⌘Q]].',
              {
                text: 'In Finder, open the __Go__ menu, choose __Go to Folder…__, paste this, and press [[Enter]].',
                copy: [
                  {
                    what: 'the folder on the new Mac',
                    text: '~/Library/Application Support/CoreLive/',
                  },
                ],
              },
              'Rename the folder `offline` there to `notes of this Mac`. What you wrote on this Mac stays in it, but CoreLive does not show it.',
              'Drag the folder `offline` from the old Mac into the folder `CoreLive`, beside `notes of this Mac`.',
              'Open CoreLive.',
            ],
            picture: 'folder-new-mac',
          },
        ],
        worked:
          'You see your notes, and **Your year** has your finished lines.',
        stuck: [
          {
            sign: 'Your notes are not there?',
            text: 'Quit CoreLive. Rename the folder `offline` in the folder `CoreLive` to `empty notes`, because CoreLive may have made it new. Then put the folder from the old Mac in again. Its name has to be `offline`.',
          },
        ],
        notes: [
          'Fonts, colors, **Clear finished lines** and **Daily lines** come along. Set these again: all of **Settings ▸ General** and **Settings ▸ Shortcuts & sound**, **Window opacity** in **Settings ▸ Appearance**, and the three switches for the window in **Settings ▸ LiveEditor**. Connect your AI agents again too.',
          'If you use an account, open **Details** on the new Mac, and click **Sign in**. If it is not there, click **Sign in** in **Settings ▸ Account**.',
        ],
        related: ['where-is-my-writing', 'account', 'copy-of-my-writing'],
        words:
          'transfer migrate migration computer second another sync restore',
      },
    ],
  },
  {
    title: 'Account and connections',
    articles: [
      {
        slug: 'chrome',
        question: 'How do I add a page from Chrome?',
        answer:
          'Add the CoreLive extension once. Then click its button on a page you read, and the page is in your finished lines of today.',
        before:
          'The page is a finished line like every other. An AI agent that you connect to CoreLive can read these lines too, and may send them to the company that runs its model.',
        stepsTitle: 'Add the extension once',
        steps: [
          'In CoreLive, open **Settings ▸ Connections**. If it asks you to move CoreLive first, click **Move to Applications** in **Settings ▸ General**. CoreLive opens again, and you open **Settings ▸ Connections** once more.',
          'Open **How to add it to Chrome**.',
          {
            text: 'Click **Show extension folder**. Finder shows the folder.',
            picture: 'settings-chrome',
          },
          {
            text: 'Paste this into the address bar of Chrome.',
            copy: [{ what: 'the address', text: 'chrome://extensions' }],
          },
          'Turn on __Developer mode__ at the top right of that page, and leave it on. Chrome wants this for every extension that does not come from its store, and turns the extension off without it.',
          {
            text: 'Drag the folder `chrome-extension` from Finder onto that page. CoreLive is in the list then.',
            picture: 'chrome-extensions',
          },
          'In CoreLive, turn on **Chrome extension**. It is in the picture of step 3.',
        ],
        ways: [
          {
            title: 'Add the page you read',
            steps: [
              'Click the CoreLive button in the toolbar of Chrome, or press [[⌥⇧K]]. If you do not see the button, click the puzzle piece in the toolbar first.',
              'Change the text under **Finished line** or the **Category**, if you like.',
              'Click **Add to finished**. The page is in **Details** and in **Your year**, with its title and address. It is not written into a note.',
            ],
            worked:
              'The small window says “Added to” with the name of the category. If it says something else: [Why can’t Chrome add the page?](/help/chrome-does-not-add)',
            picture: 'chrome',
          },
        ],
        worked:
          'Chrome shows CoreLive on that page, and the switch in CoreLive is on.',
        stuck: [
          {
            sign: 'CoreLive is not on that page?',
            text: 'Look whether __Developer mode__ is on. Then drag the whole folder `chrome-extension` onto the page again.',
          },
        ],
        notes: [
          'If CoreLive is not open, it starts by itself in the background.',
          'To take the extension out of Chrome, click __Remove__ on the same page `chrome://extensions`.',
        ],
        explains: [
          'mac-settings#connections-chrome-extension',
          'mac-settings#connections-show-extension-folder',
        ],
        related: [
          'chrome-does-not-add',
          'categories',
          'reference/mac-settings#connections-chrome-extension',
        ],
        words: 'browser extension web article link url read bookmark website',
      },
      {
        slug: 'ai-agents',
        question: 'How do I connect an AI agent?',
        answer:
          'Click **Connect** in **Settings ▸ Connections**. Then the agent can read and change your notes and finished lines.',
        before:
          'A connected agent can read and change your notes, finished lines (also those from Chrome), categories and settings, and may send what it reads to the company that runs its model. CoreLive does not ask before each step, and it keeps no copy of a note that an agent replaces. Connect only an agent that you trust.',
        stepsTitle: 'Connect an agent',
        steps: [
          '[Make a copy of your writing](/help/copy-of-my-writing), so that you can go back to it.',
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **Connections** on the left. If you do not see it, your CoreLive is older: [get the newest version](/help/updates).',
          'If you see **Move to Applications** there, click it. CoreLive opens again, and you open **Settings ▸ Connections** once more.',
          'Click **Connect** beside Claude Code, Codex, Gemini CLI, Antigravity CLI or Devin CLI. After a moment, it says “Connected”.',
          {
            text: 'Start a new session in the agent, and ask it something.',
            copy: [{ what: 'the question', text: 'What did I finish today?' }],
          },
        ],
        worked: 'The agent answers with your finished lines of today.',
        stuck: [
          {
            sign: 'The agent does not know CoreLive?',
            text: '[Why does my AI agent not find CoreLive?](/help/agent-does-not-connect)',
          },
        ],
        ways: [
          {
            title: 'What each status means',
            terms: [
              {
                name: '“Connected”',
                text: 'The agent can use CoreLive in every new session. Gemini CLI does so only in folders that you trust.',
              },
              {
                name: '“Not connected”',
                text: 'Click **Connect**.',
              },
              {
                name: '“Not installed”',
                text: 'CoreLive did not find the agent. Click **Install page**, and install it. Then come back to Settings, and click **Connect**.',
              },
              {
                name: 'Another message',
                text: 'Settings can also say “Connected to another copy of CoreLive”, “has something else under the name corelive”, “did not say whether it is connected”, or “CoreLive cannot read”. [This is what to do](/help/agent-does-not-connect).',
              },
            ],
          },
          {
            title: 'Disconnect an agent',
            text: 'Click **Disconnect** beside the agent. A session that was open may keep CoreLive until you end it. Devin CLI can use CoreLive as long as Claude Code is connected, so disconnect both. If it says that your login shell did not answer, nothing was changed. [This is what you can do](/help/agent-does-not-connect).',
          },
          {
            title: 'Any other agent',
            steps: [
              {
                text: 'MCP is a common way for agents to use other programs. Add this command to your agent as an MCP server with the name `corelive`. It is in Settings too, below “Another agent”. Copy it from there if CoreLive is in another Applications folder.',
                copy: [{ what: 'the command', text: AGENT_COMMAND }],
              },
            ],
          },
        ],
        notes: [
          'The agent has to run on the same Mac. You need no account for your notes and finished lines.',
          'A window or a page that an agent opens appears behind the window you use, so you can type on. Up to version 0.38, it comes to the front.',
          `The [list of tools](/help/reference/agent-tools) shows the ${TOOL_COUNT} things that an agent can do, with an example for each.`,
          '[This is the entry for Cursor](/help/cursor). Many agents with a settings file take the same one.',
        ],
        picture: 'settings-agents',
        explains: [
          'mac-settings#connections-connect',
          'mac-settings#connections-disconnect',
          'mac-settings#connections-copy',
        ],
        related: [
          'reference/agent-tools',
          'agent-does-not-connect',
          'where-is-my-writing',
        ],
        words:
          'mcp claude codex cursor gemini antigravity devin assistant automation server model context disconnect',
      },
      {
        slug: 'cursor',
        question: 'How do I connect Cursor?',
        answer:
          'Add one entry to its file `mcp.json`, and restart Cursor. Then it can read and change your notes and finished lines.',
        before:
          'Cursor can then also read the lines that you added from Chrome, and may send what it reads to the company that runs its model. CoreLive does not ask before each step of an agent, and it keeps no copy of a note that an agent replaces. [Copy your writing](/help/copy-of-my-writing) first.',
        steps: [
          {
            text: 'In Finder, open the __Go__ menu, choose __Go to Folder…__, paste this, and press [[Enter]].',
            copy: [{ what: 'the folder of Cursor', text: '~/.cursor/' }],
          },
          'If the file `mcp.json` is there, make a copy of it first, so that you can go back to it. Then open it in Cursor. If it is not there, make a new text file in Cursor, and save it with this name. In the window for saving, press command, shift and G together, and paste `~/.cursor/`.',
          {
            text: 'Paste one of these two texts.',
            copy: [
              {
                label:
                  'The file is new or empty, or has only `"mcpServers": {}` in it: put this in place of all that is in it.',
                what: 'the whole file for Cursor',
                text: JSON.stringify(
                  { mcpServers: { corelive: AGENT_ENTRY } },
                  null,
                  2,
                ),
              },
              {
                label:
                  'The file has other entries already: find the line `"mcpServers": {`, and put this below it. The comma at its end belongs to it.',
                what: 'the entry for Cursor',
                text: `"corelive": ${JSON.stringify(AGENT_ENTRY, null, 2)},`,
              },
            ],
          },
          'Save the file, and restart Cursor.',
        ],
        worked: 'You ask Cursor what you finished today, and it knows.',
        stuck: [
          {
            sign: 'Cursor does not know CoreLive?',
            text: 'Compare the file with the text here. A missing comma or bracket is enough. If it is the same: [Why does my AI agent not find CoreLive?](/help/agent-does-not-connect)',
          },
        ],
        notes: ['To take the connection away, delete the entry from the file.'],
        related: [
          'ai-agents',
          'reference/agent-tools',
          'agent-does-not-connect',
        ],
        words: 'mcp json entry editor agent',
      },
      {
        slug: 'account',
        question: 'Do I need an account?',
        answer:
          'No. You need one only for CoreLive Dashboard, which shows the lines of all your Macs in the browser.',
        before:
          'Connecting sends a copy of all your finished lines to your account, with their times and with the names and colors of your categories. A Mac belongs to one account. To switch to another one, you first have to [delete the old one](/help/delete-account).',
        stepsTitle: 'Connect an account',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **Account** on the left.',
          {
            text: 'Click **Sign in**, and then **Continue in your browser** in the new window.',
            picture: 'sign-in-window',
          },
          'Sign in in your browser, with Google or with an address and a password. If the browser knows an account already, it asks whether your Mac should use that one. Then the window of CoreLive closes by itself, or it says “You are signed in”. Click **Open LiveEditor** in that case.',
          'Open Settings again, choose **Account**, and click **Connect this Mac**.',
        ],
        worked:
          '**Settings ▸ Account** says “Up to date”, or that your lines are on CoreLive Dashboard.',
        stuck: [
          {
            sign: 'Nothing happens in the browser?',
            text: 'Click **Open browser again** in CoreLive.',
          },
          {
            sign: 'The sign-in does not work?',
            text: 'Click **Trouble signing in?** below the buttons, in the window of CoreLive or on the page in your browser.',
          },
          {
            sign: 'Only one line is missing?',
            text: '[Why is a finished line missing in CoreLive Dashboard?](/help/missing-in-dashboard)',
          },
        ],
        notes: [
          'The text of your notes and files stays on this Mac. A file that you opened has a category with its name, and that name goes to your account.',
          'With **Not now**, nothing is sent.',
          'You can [delete the account](/help/delete-account) at any time. [This is what it keeps](/privacy).',
          'You forgot the password, or have none? [These are the ways in](/help/sign-in).',
          'Without a connection you can go on writing. Finished lines wait on your Mac until you are online.',
        ],
        picture: 'settings-account',
        explains: [
          'mac-settings#account-sign-in',
          'mac-settings#account-connect-this-mac',
          'mac-settings#account-not-now',
        ],
        related: ['dashboard', 'sign-out', 'where-is-my-writing'],
        words:
          'sign in, log in, cannot sign in, login account password forgot code register google email sync cloud privacy private',
      },
      {
        slug: 'sign-in',
        question: 'How do I sign in, or get back in?',
        answer:
          'Open [the sign-in page](/login). Type your address and your password, or press “Continue with Google”.',
        ways: [
          {
            title: 'You forgot your password',
            steps: [
              'Type your address on [the sign-in page](/login), and press “Forgot password?” above the password.',
              'Open the email from CoreLive, and type the code with 6 digits.',
              'Set a new password. It signs you out everywhere else. CoreLive on your Mac keeps every line, and asks you to sign in again in **Settings ▸ Account**.',
            ],
          },
          {
            title: 'You have no password at hand',
            text: 'Type your address, and press “Email me a code”. The code signs you in once, and your password stays as it is.',
          },
          {
            title: 'You never had a password',
            text: 'An account that you made with Google has none. Press “Continue with Google”.',
          },
          {
            title: 'You forgot the address',
            text: 'On your Mac, **Settings ▸ Account** shows it. Your username works too.',
          },
          {
            title: 'A code is asked for after the password',
            text: 'This browser is new for your account. The code goes to your address, and a browser that you used before asks for none.',
          },
          {
            title: 'The account is locked',
            text: 'There were too many wrong passwords or codes. The page says how long you have to wait.',
          },
        ],
        worked:
          'You see CoreLive Dashboard, or CoreLive on your Mac opens again.',
        stuck: [
          {
            sign: 'The code does not arrive?',
            text: 'Look into the spam folder. You can send a new code every half minute. Only the newest one works, and for ten minutes.',
          },
          {
            sign: 'The sign-in does not load?',
            text: 'Allow cookies and scripts for corelive.app in your browser, and load the page again. A blocker can stop them.',
          },
        ],
        notes: [
          'CoreLive on your Mac works without an account. [This is what the account is for](/help/account).',
        ],
        related: ['account', 'dashboard', 'sign-out'],
        words:
          'sign in, log in, cannot sign in, login password forgot forgotten reset code email username google locked new browser',
      },
      {
        slug: 'dashboard',
        question: 'What does CoreLive Dashboard show?',
        answer:
          'The lines you finished on all Macs that you connect, in your browser: today, a whole year, and a search through all of them.',
        stepsTitle: 'Open it',
        steps: [
          '[Connect this Mac with an account](/help/account), if you have not done it yet.',
          'Open [CoreLive Dashboard](/home). In CoreLive it is in the menu of the icon at the top right: **Open Dashboard in browser ↗**.',
          'Click a day in “Activity” to see what you finished.',
        ],
        worked:
          'You see today at the top, and your year beside it. On a phone the year is below.',
        stuck: [
          {
            sign: 'You see a sign-in page?',
            text: 'Sign in with the same account as in CoreLive.',
          },
          {
            sign: 'A line is missing?',
            text: '[Why is a finished line missing in CoreLive Dashboard?](/help/missing-in-dashboard)',
          },
        ],
        notes: [
          'To save a day as a picture, click the day, and click **Save as image**.',
          'Each cell of the year is one day. If you have older lines, the arrow to the left above the year (**Earlier year**) shows the 365 days before. [Your year in CoreLive for Mac](/help/your-year) shows the same without an account.',
          'The **Journal** lists all finished lines. You can search it, or choose a period and a category. “Activity” then shows only the lines of that category.',
          '**Download as text** in its Settings saves all of your finished lines in one file.',
          '[EXP+](/help/exp) shows the same lines by category, and what today added.',
        ],
        picture: 'dashboard',
        explains: [
          'mac-settings#account-open-corelive-dashboard',
          'menus#menu-bar-icon-open-dashboard-in-browser',
        ],
        related: [
          'your-year',
          'account',
          'missing-in-dashboard',
          'sign-out',
          'reference/dashboard',
        ],
        words:
          'heatmap picture image share dashboard web browser online journal search exp heatmap several macs',
      },
      {
        slug: 'exp',
        question: 'What is EXP+?',
        answer:
          'A page of CoreLive Dashboard that shows how many lines you have finished in each category, and what today added. EXP is short for experience points.',
        stepsTitle: 'Look at it',
        steps: [
          'Open [EXP+](/exp) in CoreLive Dashboard. Each circle is a category, and a line that you finish counts in it by itself.',
          'Click a category, such as Work. Its finished lines open, the newest ones first.',
        ],
        ways: [
          {
            title: 'Change a category',
            text: 'Click the category, and then **Edit category**. There you change its name, its color and its place, or delete it. It changes on your Macs too.',
          },
          {
            title: 'Make a category',
            text: 'Click **Add category**. On your Mac, it is in the menu at the top left as well.',
          },
        ],
        worked:
          'You finish a line in CoreLive for Mac, and a moment later its category has one more, with “today” beside the number.',
        stuck: [
          {
            sign: 'Nothing from today beside a category?',
            text: 'No line of it is from today, or your Mac has not sent it yet. [Why is a finished line missing in CoreLive Dashboard?](/help/missing-in-dashboard)',
          },
          {
            sign: 'A line counts in the wrong category?',
            text: 'In CoreLive for Mac, click **Details**, and **Change category** beside the line. EXP+ follows by itself.',
          },
        ],
        notes: [
          'The number of a category is the one in the list on the left. The lines of the categories inside it count as well.',
          'The circle gets a stronger color at 1, 20, 100 and 300 lines. A ring around it means that a line is from today.',
          'When you delete a category, its lines are not deleted. You choose the category that gets them.',
        ],
        picture: 'exp',
        explains: [
          'dashboard#the-list-on-the-left-exp',
          'dashboard#exp-a-category',
        ],
        related: ['dashboard', 'categories', 'reference/dashboard'],
        words:
          'exp, experience points skill tree skills constellation level talent progress circles sort',
      },
      {
        slug: 'sign-out',
        question: 'What happens when I sign out?',
        answer:
          'Your writing stays on this Mac, and CoreLive sends nothing more to your account.',
        before:
          'A Mac belongs to the first account that you connect it with. If you sign in with another one while that account exists, CoreLive sends nothing.',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, and choose **Account** on the left.',
          'Click **Sign out**. CoreLive asks once more, so click **Sign out** again.',
        ],
        worked: '**Settings ▸ Account** shows **Sign in** again.',
        stuck: [
          {
            sign: 'It says “You are still signed in, because LiveEditor could not save your writing”?',
            text: 'Click **Open LiveEditor**, and [save your writing](/help/not-saved) first.',
          },
          {
            sign: 'You see the button “Clear again”?',
            text: 'A part of the sign-in is still on this Mac. Click the button to delete it.',
          },
        ],
        notes: [
          'What is already in your account stays there, until you [delete the account](/help/delete-account).',
          'You can go on writing and finishing lines. When you sign in to the same account again, CoreLive sends what you finished in the meantime.',
        ],
        picture: 'settings-sign-out',
        explains: ['mac-settings#account-sign-out'],
        related: ['account', 'where-is-my-writing', 'remove'],
        words: 'log out logout disconnect delete remove account',
      },
      {
        slug: 'delete-account',
        question: 'How do I delete my account?',
        answer:
          'Click **Delete account** in the Settings of CoreLive Dashboard. The notes and finished lines on your Macs stay there.',
        before:
          'Nobody can undo this. The finished lines in the account are gone then. The ones on your Macs stay, but a few of them may have their words only in the account. Step 2 saves those.',
        steps: [
          'Open [the Settings of CoreLive Dashboard](/settings), and go to **Account**.',
          'Click **Download as text**, and keep the file. Some lines on your Mac can say that their text is on CoreLive Dashboard. Then their words are only in the account, and in this file.',
          'Click **Delete account**. A window shows the email address of the account.',
          'Type `delete` in the field, and click **Delete account** there.',
        ],
        worked:
          'You see the start page of the website. If a Mac that is still signed in is online, **Settings ▸ Account** there says a little later that the account was deleted.',
        stuck: [
          {
            sign: 'It says “Your data is deleted. The sign-in could not be removed. Try again.”?',
            text: 'Click **Delete account** once more.',
          },
        ],
        notes: [
          'It deletes the finished lines, the categories and everything else in the account, and then the sign-in.',
          'The page about [privacy](/privacy) says what stays after that.',
          'A Mac that is signed out learns of the deletion the next time you sign in there.',
          'To use CoreLive Dashboard again, click **Sign in** in **Settings ▸ Account** on your Mac, and sign in with any account. The same email address works again. CoreLive asks before it sends anything. After **Connect this Mac**, a copy of the finished lines on that Mac goes there. Lines that you had undone stay out, and so do lines without their text.',
        ],
        picture: 'delete-account',
        explains: ['dashboard#settings-delete-account'],
        related: ['sign-out', 'remove', 'account'],
        words:
          'remove close cancel account data privacy gdpr erase everything forget',
      },
    ],
  },
  {
    title: 'About CoreLive',
    articles: [
      {
        slug: 'requirements',
        question: 'What do I need to run CoreLive?',
        answer:
          'A Mac with Apple silicon, which means a chip made by Apple, and macOS 13 or later.',
        stepsTitle: 'Look at your Mac',
        steps: [
          'Open the Apple menu at the top left of the screen, and choose __About This Mac__.',
          'Next to __Chip__ you see a name from Apple, such as Apple M3. A Mac that says __Processor__ and Intel cannot run CoreLive.',
          'Next to __macOS__ you see your version. It has to be 13 or higher.',
        ],
        worked: 'You see a chip from Apple, and macOS 13 or higher.',
        stuck: [
          {
            sign: 'Your macOS is older than 13?',
            text: 'Open the Apple menu, choose __System Preferences…__, and then __Software Update__.',
          },
          {
            sign: 'Your Mac has a chip from Intel?',
            text: 'CoreLive does not run on it. [CoreLive Dashboard](/help/dashboard) opens there in any browser, and shows what you finish on another Mac.',
          },
        ],
        notes: [
          'There is no CoreLive for Windows, Linux, iPhone, iPad or Android. [CoreLive Dashboard](/help/dashboard) opens in any browser.',
          'CoreLive and this help are in English.',
        ],
        picture: 'about-this-mac',
        related: ['first-line', 'free', 'updates'],
        words:
          'system requirements intel version compatible windows linux iphone ipad android pc language japanese install mobile phone m1 m2 m3 m4 chip',
      },
      {
        slug: 'alpha',
        question: 'What does Alpha mean?',
        answer:
          'CoreLive is not finished. It changes often, and a new version can work differently from the one you know. Your notes stay in a file on your Mac.',
        stepsTitle: 'Keep a copy of your notes',
        steps: COPY_STEPS,
        worked: 'The folder is in the other place, and it is still here too.',
        stuck: [FOLDER_IS_MISSING],
        ways: [
          {
            title: 'What can change',
            text: `Names, buttons, keys and settings, and what an AI agent can do in CoreLive. Something that worked before can break. The list of [all versions](${ALL_RELEASES_URL}) says what each one changed.`,
          },
          {
            title: 'If you stay with an older version',
            text: 'It goes on working on your Mac, but it can stop sending your finished lines to CoreLive Dashboard. [Get the newest version](/help/updates) then.',
          },
        ],
        notes: [
          'You see the word beside the name of CoreLive and behind its version, such as 0.37.0 Alpha. It is the same app for everybody.',
          '[More ways to copy your writing](/help/copy-of-my-writing), and [how to open a copy again](/help/bring-writing-back).',
          'If something broke, [tell us](/help/report-a-problem).',
        ],
        picture: 'folder',
        related: ['updates', 'where-is-my-writing'],
        words:
          'alpha, beta stable finished ready early unstable test preview release risk safe change break changelog new',
      },
      {
        slug: 'free',
        question: 'Does CoreLive cost anything?',
        answer:
          'No. CoreLive for Mac is free, and so is CoreLive Dashboard. There is nothing to buy in them.',
        ways: [
          {
            title: 'CoreLive for Mac',
            text: '[Download it](/download) without an account and without a card.',
          },
          {
            title: 'CoreLive Dashboard',
            text: 'You need a free account for it. [This is what it adds](/help/dashboard).',
          },
        ],
        related: ['requirements', 'account', 'first-line'],
        words:
          'price pricing free cost pay buy license subscription plan trial',
      },
      {
        slug: 'what-it-leaves-out',
        question: 'Does CoreLive have due dates, reminders or teams?',
        answer:
          'No. CoreLive is a notepad for what you have done. Nothing in it is ever late.',
        ways: [
          {
            title: 'You want to write down what you plan',
            text: 'Write it as a line. It stays open in your note as long as you like, and nothing reminds you of it.',
          },
          {
            title: 'You do something every day',
            text: '[Daily lines](/help/daily-lines) adds the same lines to your note once a day. A day without them is no mistake, and CoreLive counts no streaks.',
          },
          {
            title: 'You want to show somebody what you did',
            text: 'CoreLive has no teams and no shared notes. You can [save a note as a text file](/help/files), or save a day as a picture in [CoreLive Dashboard](/help/dashboard).',
          },
          {
            title: 'You need due dates, boards or people to assign',
            text: 'A task manager does that better. You can use both, and an [AI agent](/help/ai-agents) can write down in CoreLive what you finished there.',
          },
        ],
        related: ['first-line', 'daily-lines', 'your-year'],
        words:
          'due date deadline reminder remind notification alarm calendar priority plan planner todo task manager team share sharing collaborate assign board streak goal project',
      },
      {
        slug: 'updates',
        question: 'How do I get the newest version?',
        answer:
          'CoreLive looks for a new version by itself, and asks before it downloads one.',
        steps: [
          'Open Settings with [[⌘,]] or in the ⋯ menu, choose **General** on the left, and click **Check for updates**. It also says if you have the newest version.',
          'If a new version is there, click **Download**.',
          'When CoreLive says that it is ready, click **Restart**. CoreLive saves your writing first, and opens again with the same text.',
        ],
        worked: '**Settings ▸ General** shows the new version.',
        stuck: [
          {
            sign: 'The update does not work?',
            text: 'Quit CoreLive with [[⌘Q]], [download it](/download), and put it into the Applications folder again. When Finder asks, choose __Replace__. Your writing stays on your Mac.',
          },
        ],
        notes: [
          'Which version do you have? Press [[⌘,]] in CoreLive, and choose **General**. In an older CoreLive, choose **CoreLive ▸ About CoreLive**.',
          'LiveEditor says it too, in a line below the note with the same two buttons. The line comes when you have not typed for a moment, and it never takes a key from you. Click × to put it away. It comes again with its next news, or when CoreLive opens the next time.',
          '**CoreLive ▸ Check for Updates...** leads to the same page. When a new version is there, this item and the CoreLive icon in the menu bar name it.',
          'In CoreLive 0.36.0 and older, a window comes up and asks. Its buttons are __Download Now__, __Restart Now__ and __Later__. Look at the screen before you type on: the return key presses the blue button.',
          'If CoreLive is not in the Applications folder yet, it first offers to move there, because it can update itself only there. With **Not Now**, everything stays as it is.',
          'Nothing is downloaded, and CoreLive never restarts, before you click. After the download, it also installs the new version when you quit. If your account may not change the Applications folder, only **Restart** installs it, and macOS asks for the password of an administrator.',
        ],
        picture: 'settings-updates',
        explains: [
          'mac-settings#general-check-for-updates',
          'mac-settings#general-download',
          'mac-settings#general-restart',
          'live-editor#around-your-writing-download',
          'live-editor#around-your-writing-restart',
          'menus#corelive-check-for-updates',
        ],
        related: [
          'reference/mac-settings#general-check-for-updates',
          'requirements',
        ],
        words:
          'upgrade update install download release latest which version do i have number about',
      },
      {
        slug: 'remove',
        question: 'How do I remove CoreLive?',
        answer:
          'Quit it, and drag it from the Applications folder to the Trash. Your writing stays on your Mac until you delete its folder.',
        before:
          'If you want a file with your writing, [make a copy](/help/copy-of-my-writing) before you remove CoreLive.',
        stepsTitle: 'Remove the app',
        steps: [
          'In **Settings ▸ General**, turn off **Start at login**. In **Settings ▸ Connections**, turn off **Chrome extension**.',
          'If you connected an AI agent, click **Disconnect** beside it in **Settings ▸ Connections**. For Cursor or another agent that you connected by hand, and if **Disconnect** does not work, open the settings file of the agent, look at the entry `corelive`, and delete it if it starts CoreLive.',
          'Quit CoreLive with [[⌘Q]].',
          'In Finder, open the Applications folder, and drag CoreLive to the Trash.',
        ],
        ways: [
          {
            title: 'Delete your writing too',
            text: 'Nobody can bring it back after that, so [make a copy](/help/copy-of-my-writing) first.',
            picture: 'folder-of-apps',
            steps: [
              {
                text: 'In Finder, open the __Go__ menu, choose __Go to Folder…__, paste this, and press [[Enter]]. The folders of all your apps are there, so touch only the one named `CoreLive`.',
                copy: [
                  {
                    what: 'the folder',
                    text: '~/Library/Application Support/',
                  },
                ],
              },
              'Drag the folder `CoreLive` to the Trash. When the Trash is empty, your writing is gone from this Mac.',
            ],
          },
        ],
        worked: 'CoreLive is not in the Applications folder any more.',
        stuck: [
          {
            sign: 'macOS says that CoreLive is open?',
            text: 'Click its icon at the top right of the screen, and choose **Quit**. If there is no icon, open CoreLive once more, and press [[⌘Q]].',
          },
        ],
        notes: [
          'Copies in Time Machine, files you saved, and lines in your account stay. You can [delete the account](/help/delete-account) too.',
          'The extension stays in Chrome until you remove it on the page `chrome://extensions`.',
        ],
        related: ['copy-of-my-writing', 'sign-out', 'where-is-my-writing'],
        words: 'uninstall delete app trash bin erase deinstall dmg',
      },
    ],
  },
]
