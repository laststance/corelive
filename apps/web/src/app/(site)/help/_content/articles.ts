import { DEFAULT_LIVE_EDITOR_TOAST_DURATION_MS } from '@corelive/desktop-contract/live-editor-constants'
import { DAILY_LINES_MAX } from '@corelive/desktop-contract/offline-workspace-v2'

import { AGENT_TOOLS } from './reference/agentTools'
import type { Topic } from './types'

/** The helper inside the installed app that AI agents start. */
const AGENT_COMMAND = '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp'

const TOOL_COUNT = AGENT_TOOLS.reduce((sum, { tools }) => sum + tools.length, 0)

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
        slug: 'first-line',
        label: 'Your first line',
        question: 'How do I write my first line?',
        answer:
          'Open CoreLive, write a line, and press [[⌘ Enter]]. The line is finished, and it stays in your note.',
        steps: [
          'Open CoreLive. The window opens with an empty note.',
          'Write one thing, for example: Water the plants.',
          'Press [[⌘ Enter]]. The words are crossed out, and the line keeps its place.',
          'Press [[Enter]], and write the next one.',
        ],
        notes: [
          'You need no account and no connection. CoreLive saves while you type.',
          'You can also write many lines first, and finish them later in any order.',
        ],
        picture: 'finished-line',
        related: ['finish-a-line', 'undo', 'categories', 'open-from-any-app'],
        words: 'start begin new getting started tutorial task todo',
      },
      {
        slug: 'finish-a-line',
        label: 'Finish a line',
        question: 'How do I finish a line?',
        answer: 'Click in the line, and press [[⌘ Enter]].',
        steps: [
          'Click anywhere in the line. The arrow keys bring you there too.',
          'Press [[⌘ Enter]]. CoreLive writes `- [x]` in front of the line, and the words are crossed out.',
          'To see the day and the time, press **Details** at the top of the window.',
        ],
        notes: [
          'Every time counts. When you do the same thing again tomorrow, write it and finish it again.',
          'Nothing happens on an empty line, or on a line that is finished already.',
          'In a category that is marked **For notes**, [[⌘ Enter]] only starts a new line.',
          'The list of finished lines keeps the first 255 characters of a line. The note keeps all of them.',
        ],
        picture: 'finished-line',
        related: ['undo', 'clear-finished-lines', 'enter-starts-a-new-line'],
        words: 'complete done check off tick checkbox command enter',
      },
      {
        slug: 'undo',
        label: 'Undo a finished line',
        question: 'How do I bring a finished line back?',
        answer:
          'Press **Details**, find the line, and press **Undo** below it. There is no time limit.',
        steps: [
          'Press **Details** at the top of the window.',
          'Find the line under “Recent completions”. The newest one is at the top.',
          'Press **Undo**. The line is open again in its note.',
        ],
        notes: [
          `It is faster right after you finish a line. For ${DEFAULT_LIVE_EDITOR_TOAST_DURATION_MS / 1000} seconds, an arrow beside **Details** does the same.`,
          'When a line is only in the wrong category, press **Change category** instead. Its time stays.',
          '[[⌘Z]] takes back what you typed. For a finished line, use **Undo** in **Details**.',
          'Without an account, a finished line also stands under “Completion updates”, with “Waiting to sync”. That is normal. The line is saved on your Mac.',
        ],
        picture: 'details',
        related: [
          'finish-a-line',
          'categories',
          'reference/live-editor#details-undo',
        ],
        words: 'mistake wrong restore reopen uncheck unfinish back history',
      },
      {
        slug: 'clear-finished-lines',
        label: 'Clear finished lines',
        question: 'Can finished lines leave my note?',
        answer:
          'Yes. Turn on **Clear finished lines** in **Settings ▸ LiveEditor**.',
        steps: [
          'Press [[⌘,]] to open Settings, and choose **LiveEditor** at the top.',
          'Turn on **Clear finished lines**.',
          'Set **Clear delay** to how long a line stays after you finish it.',
        ],
        notes: [
          'A line that left the note is still in **Details**, and it still counts for your year.',
          'You can also delete a finished line from the note yourself. It stays in **Details** too.',
        ],
        related: [
          'finish-a-line',
          'undo',
          'reference/mac-settings#liveeditor-clear-finished-lines',
        ],
        words: 'remove hide disappear clean empty archive delete done',
      },
    ],
  },
  {
    title: 'Categories and notes',
    articles: [
      {
        slug: 'categories',
        label: 'Categories',
        question: 'How do I sort lines into categories?',
        answer:
          'Every category has its own note. Choose one in the menu above your writing, and write there.',
        steps: [
          'Click the name of the category above your writing. On a new Mac it is General.',
          'Choose **Create category…**, and give it a name and a color.',
          'Press **Create**, and press [[esc]] to close the menu.',
          'Click in the empty note, and write.',
          'Use the same menu to go from one note to another.',
        ],
        notes: [
          '**Inside** puts a category into another one. There are two levels.',
          'To rename or delete a category, choose **Manage categories…** and click it. When you delete one, you choose which category gets its writing.',
          'General keeps its name, and it cannot be deleted.',
          '**Settings ▸ Categories** has the same form.',
        ],
        picture: 'categories',
        related: ['notes', 'daily-lines', 'reference/live-editor'],
        words: 'project list folder tag group organize label color subcategory',
      },
      {
        slug: 'notes',
        label: 'Notes',
        question: 'How do I write notes that are not tasks?',
        answer:
          'Mark a category **For notes**. There, [[⌘ Enter]] starts a new line, and nothing is finished.',
        steps: [
          'Open the menu above your writing, and choose **Create category…**. For a category you have, choose **Manage categories…** and click it.',
          'Turn on **For notes**.',
          'Press **Create** or **Save**.',
        ],
        notes: [
          'Headings, bold words, links and code in Markdown stand out in these notes. CoreLive never changes the text for that.',
        ],
        picture: 'notes',
        related: ['categories', 'files', 'enter-starts-a-new-line'],
        words: 'markdown writing journal text heading meeting ideas',
      },
      {
        slug: 'daily-lines',
        label: 'Daily lines',
        question: 'How do I get the same lines every day?',
        answer:
          'Write them into **Settings ▸ LiveEditor ▸ Daily lines**. CoreLive adds them to a note once a day.',
        steps: [
          'Press [[⌘,]] to open Settings, and choose **LiveEditor** at the top.',
          'Write one line in each row of **Daily lines**.',
          'Choose the category under **Add to**.',
          'Press **Save**. The lines for today are in the note at once.',
        ],
        notes: [
          'A line that is still open in the note is not added a second time.',
          'The lines come at midnight, at the end of the note. When CoreLive is closed, they come when you open it.',
          `There is room for ${DAILY_LINES_MAX} lines. To stop, empty the list and press **Save**.`,
        ],
        picture: 'settings-daily-lines',
        related: [
          'categories',
          'finish-a-line',
          'reference/mac-settings#liveeditor-daily-lines',
        ],
        words: 'repeat recurring routine habit template every morning',
      },
    ],
  },
  {
    title: 'Window and look',
    articles: [
      {
        slug: 'open-from-any-app',
        label: 'Shortcut',
        question: 'How do I open CoreLive from any app?',
        answer: 'Press [[⌥ Space]]. Press it again, and the window is gone.',
        steps: [
          'To use other keys, press [[⌘,]] and choose **Shortcuts & Sound** at the top.',
          'Click the box below **Toggle shortcut**.',
          'Press the new keys. [[esc]] cancels, and [[delete]] turns the shortcut off.',
        ],
        notes: [
          '**Second toggle shortcut** adds more keys for the same window.',
          'One key alone works too, such as the right [[⌥]]. macOS then asks for permission, because CoreLive has to notice that key in other apps. After you allow it, choose the key again.',
          '[[⌘/]] lists the keys you chose, and those of the menus.',
        ],
        picture: 'settings-shortcuts',
        related: ['shortcut-does-nothing', 'keep-the-window', 'reference/keys'],
        words: 'shortcut hotkey keyboard global option space toggle quick',
      },
      {
        slug: 'keep-the-window',
        label: 'Window',
        question: 'How do I keep the window where I need it?',
        answer:
          'Settings has a switch for each way: on top of other apps, on every desktop, or gone when you leave.',
        points: [
          '**Keep on top** in **Settings ▸ LiveEditor** keeps LiveEditor above the windows of other apps.',
          '**Show on all desktops** in **Settings ▸ Application** shows it on every desktop, also beside an app that fills the screen.',
          '**Hide when switching apps** in **Settings ▸ LiveEditor** hides it when you click another app, and brings it back when you return.',
          '**Opacity** in LiveEditor lets you see what is behind the window.',
        ],
        notes: [
          'Drag the window by the empty space at its top. Drag an edge to change its size. CoreLive remembers both.',
        ],
        related: ['open-from-any-app', 'window-is-gone', 'dock-and-menu-bar'],
        words:
          'pin float always on top spaces desktop transparent opacity move resize',
      },
      {
        slug: 'dock-and-menu-bar',
        label: 'Icons',
        question: 'How do I hide the CoreLive icon?',
        answer:
          'Turn on **Hide App Icon** for the Dock, or turn off **Show in Menu Bar**, in **Settings ▸ Application**.',
        steps: [
          'Press [[⌘,]] to open Settings. It starts with **Application**.',
          'Turn on **Hide App Icon** to take the icon out of the Dock.',
          'Turn off **Show in Menu Bar** to take the icon away from the top right of the screen.',
        ],
        notes: [
          'CoreLive keeps running without icons. Your shortcut still opens it, and so does CoreLive in the Applications folder.',
          'With **Hide App Icon**, the menus of CoreLive at the top of the screen are gone too. Keep **Show in Menu Bar** on, and you can still open Settings from there.',
          '**Start at Login** is in the same place. It opens CoreLive when you log in to your Mac.',
        ],
        picture: 'settings-application',
        related: [
          'open-from-any-app',
          'window-is-gone',
          'reference/mac-settings#application-hide-app-icon',
        ],
        words: 'dock menu bar tray icon hide start login launch',
      },
      {
        slug: 'theme-and-text',
        label: 'Colors and text',
        question: 'How do I change the colors and the text?',
        answer:
          'Colors are in **Settings ▸ Appearance**, and the font and its size are in **Settings ▸ LiveEditor**.',
        points: [
          '**Mode** chooses light, dark, or the same as your Mac.',
          '**Palette** changes the colors of all windows. There are seven.',
          '**Font**, **Font size** and **Text color** change only your writing.',
        ],
        notes: [
          'System is there only for the Default palette. The other palettes stay in light or in dark.',
          'CoreLive Dashboard has its own theme. You change it in the browser.',
        ],
        picture: 'settings-appearance',
        related: [
          'reference/mac-settings#appearance-palette',
          'reference/dashboard#settings-palette',
          'keep-the-window',
        ],
        words: 'dark mode light theme palette font size color appearance',
      },
      {
        slug: 'sound',
        label: 'Sound',
        question: 'How do I turn off the sound?',
        answer:
          'Turn off **Shortcut opening sound** in **Settings ▸ Shortcuts & Sound**.',
        steps: [
          'Press [[⌘,]] to open Settings, and choose **Shortcuts & Sound** at the top.',
          'Turn off **Shortcut opening sound**.',
        ],
        notes: [
          'You can also keep the sound and choose another one. **Opening sound** has ten, and **Preview** plays the chosen one.',
          'It is the only sound of CoreLive. Finishing a line is silent.',
        ],
        related: [
          'open-from-any-app',
          'reference/mac-settings#shortcuts-sound-opening-sound',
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
        label: 'Text files',
        question: 'How do I open and save text files?',
        answer:
          'Press [[⌘O]] to open a file as a note, and [[⌘S]] to write the note to its file.',
        steps: [
          'Press [[⌘O]], and choose a text file, such as `.md` or `.txt`. It opens as a note, in a new category with the name of the file.',
          'Write as always. CoreLive saves the note on your Mac while you type.',
          'Press [[⌘S]] to write it to the file too.',
        ],
        notes: [
          'The new category is marked **For notes**, so [[⌘ Enter]] starts a new line there. To finish lines in it, [turn off For notes](/help/enter-starts-a-new-line).',
          'A note without a file gets one with [[⌘S]]. CoreLive asks where to save it.',
          'The line below your writing says whether the file has your newest text.',
          'When another app changed the file, CoreLive asks before it writes. With “Load the File”, your own text stays in **Details**, under “Preserved writing”.',
          'CoreLive opens plain text in UTF-8. It does not open pictures, PDFs or Word files.',
        ],
        related: ['where-is-my-writing', 'copy-of-my-writing', 'notes'],
        words: 'txt md markdown document import export save open',
      },
      {
        slug: 'where-is-my-writing',
        label: 'Where your writing is',
        question: 'Where is my writing?',
        answer:
          'It is on your Mac, in the folder `~/Library/Application Support/CoreLive/offline/`.',
        steps: [
          'In Finder, open the __Go__ menu, and choose __Go to Folder…__',
          'Paste `~/Library/Application Support/CoreLive/offline/`, and press [[Enter]].',
        ],
        notes: [
          'Do not change these files while CoreLive is open. To get your text out, use **Export writing** or **Save to File**.',
          'Time Machine copies this folder with the rest of your Mac.',
          'Your notes stay on your Mac, unless you export them or connect an AI agent that reads them. With an account, your finished lines and the names of your categories go to CoreLive Dashboard.',
        ],
        related: ['copy-of-my-writing', 'new-mac', 'account'],
        words: 'folder location path storage privacy data library cloud local',
      },
      {
        slug: 'copy-of-my-writing',
        label: 'Copy of your writing',
        question: 'How do I make a copy of my writing?',
        answer:
          'Press **Details**, go to the end, and press **Export writing**. You get one file with everything.',
        steps: [
          'Press **Details** at the top of the window.',
          'Go to the end of the page, and press **Export writing**.',
          'Choose where to save the file.',
        ],
        notes: [
          'The file is in JSON, so other programs can read it. CoreLive has no button that reads it back in.',
          'For one note as a text file, use **File ▸ Save to File As…**. After that, [[⌘S]] writes to this file.',
          'To bring all your writing to another Mac, copy the folder instead.',
        ],
        related: ['new-mac', 'where-is-my-writing', 'files'],
        words: 'backup export json save download',
      },
      {
        slug: 'new-mac',
        label: 'A new Mac',
        question: 'How do I move CoreLive to a new Mac?',
        answer:
          'Copy the folder `~/Library/Application Support/CoreLive/offline/` to the same place on the new Mac.',
        steps: [
          'Quit CoreLive on both Macs with [[⌘Q]].',
          'On the old Mac, copy the whole folder `~/Library/Application Support/CoreLive/offline/`.',
          'On the new Mac, install CoreLive, but do not open it yet.',
          'Put the folder into `~/Library/Application Support/CoreLive/`. Make this folder when it is not there.',
          'Open CoreLive. Your notes and finished lines are there.',
        ],
        notes: [
          'Migration Assistant copies this folder too. Then you have nothing to do.',
          'Shortcuts and window settings are in another file. Set them again on the new Mac.',
          'If you use an account, sign in again on the new Mac.',
        ],
        related: ['where-is-my-writing', 'account', 'copy-of-my-writing'],
        words: 'transfer migrate migration computer second mac sync restore',
      },
      {
        slug: 'updates',
        label: 'Updates',
        question: 'How do I get the newest version?',
        answer:
          'CoreLive looks for a new version by itself, and asks before it installs one.',
        steps: [
          'When CoreLive says that a new version is available, press “Download Now”.',
          'When the download is done, press “Restart Now”. CoreLive saves your writing first.',
        ],
        notes: [
          'To look right now, choose **CoreLive ▸ Check for Updates...**, or press **Check for Updates** in **Settings ▸ Updates**.',
          'With “Later” before the download, CoreLive asks again. With “Later” after it, the new version is installed when you quit CoreLive.',
        ],
        picture: 'settings-updates',
        related: [
          'reference/mac-settings#updates-check-for-updates',
          'where-is-my-writing',
        ],
        words: 'upgrade version install download release new',
      },
    ],
  },
  {
    title: 'Connect',
    articles: [
      {
        slug: 'chrome',
        label: 'Chrome extension',
        question: 'How do I add a page from Chrome?',
        answer:
          'Add the CoreLive extension once. Then press its button on a page you read, and the page is a finished line.',
        steps: [
          'In CoreLive, open **Settings ▸ Application**, and turn on **Chrome extension**.',
          'Press **Show Extension Folder**. Finder shows the folder.',
          'In Chrome, open `chrome://extensions`, and turn on __Developer mode__.',
          'Drop the folder on that page.',
          'Open a page you want to keep. Press the CoreLive button in the toolbar of Chrome, or [[⌥⇧K]].',
          'Change the title or the category if you like, and press “Add to finished”.',
        ],
        notes: [
          'The line has the title of the page and its address. You find it in **Details**. It is not written into a note.',
          'When CoreLive is not open, it starts by itself in the background.',
        ],
        related: [
          'chrome-does-not-add',
          'categories',
          'reference/mac-settings#application-chrome-extension',
        ],
        words: 'browser extension web page article link url read bookmark',
      },
      {
        slug: 'ai-agents',
        label: 'AI agents',
        question: 'How do I connect an AI agent?',
        answer:
          'Add the command of CoreLive to your agent. Then it can read and write your notes and finished lines through MCP.',
        steps: [
          'Open Terminal.',
          'Run the command for your agent. For an agent with a settings file, such as Cursor, add the entry instead.',
          'Restart the agent.',
          'Ask it: `Read my current note, add "Send the invoice" as a task, and tell me what I finished today.`',
        ],
        code: [
          {
            label: 'Claude Code',
            text: `claude mcp add --scope user --transport stdio corelive -- "${AGENT_COMMAND}"`,
          },
          {
            label: 'Codex',
            text: `codex mcp add corelive -- "${AGENT_COMMAND}"`,
          },
          {
            label: 'Settings file',
            text: JSON.stringify(
              {
                mcpServers: { corelive: { command: AGENT_COMMAND, args: [] } },
              },
              null,
              2,
            ),
          },
        ],
        notes: [
          'The agent has to run on the same Mac. You need no account for your notes and finished lines.',
          'The agent can read all your notes in CoreLive. Connect only an agent that you trust with them.',
          'The [list of tools](/help/reference/agent-tools) shows everything an agent can do, with an example for each.',
        ],
        related: [
          'reference/agent-tools',
          'agent-does-not-connect',
          'where-is-my-writing',
        ],
        words:
          'mcp claude codex cursor assistant automation server model context',
      },
      {
        slug: 'account',
        label: 'Account',
        question: 'Do I need an account?',
        answer:
          'No. You need one only for CoreLive Dashboard, which shows your year in the browser.',
        steps: [
          'Press [[⌘,]] to open Settings, and choose **Account** at the top.',
          'Press **Sign in**, and then “Sign in with Google” in the new window. Your browser opens for that.',
          'After the sign-in, open Settings again with [[⌘,]], choose **Account**, and press **Connect this Mac**.',
        ],
        notes: [
          'After that, your finished lines go to your account with their times, and so do the names of all your categories. The text of your notes and files stays on this Mac.',
          'A file that you opened has a category with its name, so that name goes to your account too.',
          'With **Not now**, nothing is sent.',
          'Without a connection you can go on writing. Finished lines wait on your Mac until you are online.',
        ],
        picture: 'settings-account',
        related: ['dashboard', 'sign-out', 'where-is-my-writing'],
        words: 'sign in login register google email sync cloud connect',
      },
      {
        slug: 'dashboard',
        label: 'CoreLive Dashboard',
        question: 'How do I see my year?',
        answer:
          'Open CoreLive Dashboard in your browser. Each cell of its heatmap is one day of the last 365.',
        steps: [
          '[Connect this Mac](/help/account) with an account, if you have not done it yet.',
          'Click the CoreLive icon at the top right of the screen, and choose **Open Dashboard in browser ↗**.',
          'Click a day to see what you finished.',
        ],
        notes: [
          'A cell gets warmer when the day has more finished lines. A day without one is a “rest day”.',
          'With the keyboard, the arrow keys go from day to day and from week to week.',
          'The “Completion journal” below lists all finished lines. You can search it, or choose a period and a category.',
          '**Skill Tree** holds only tasks from the old web to-do list. Lines from CoreLive for Mac are in the journal.',
        ],
        related: ['account', 'reference/dashboard', 'missing-in-dashboard'],
        words:
          'heatmap history statistics calendar journal review skill tree activity',
      },
      {
        slug: 'sign-out',
        label: 'Sign out',
        question: 'What happens when I sign out?',
        answer:
          'Your writing stays on this Mac, and CoreLive sends nothing more to your account.',
        steps: [
          'Open **Settings ▸ Account**, and press **Sign out**.',
          'Press **Sign out** again to confirm.',
        ],
        notes: [
          'What is already in your account stays there.',
          'You can go on writing and finishing lines. When you sign in to the same account again, CoreLive sends the lines that waited.',
        ],
        related: ['account', 'where-is-my-writing'],
        words: 'log out logout disconnect remove account',
      },
    ],
  },
  {
    title: 'When something does not work',
    articles: [
      {
        slug: 'window-is-gone',
        label: 'The window is gone',
        question: 'Where did my window go?',
        answer:
          'It is hidden, and your writing is saved. Your shortcut brings it back. On a new Mac it is [[⌥ Space]].',
        points: [
          'Click CoreLive in the Dock.',
          'Or click the CoreLive icon at the top right of the screen, and choose **Toggle LiveEditor**.',
          'Or open CoreLive again from the Applications folder. This works without any icon and without a shortcut.',
        ],
        notes: [
          'If it leaves when you click another app, turn off **Hide when switching apps** in **Settings ▸ LiveEditor**.',
          'If it is on another desktop, turn on **Show on all desktops** in **Settings ▸ Application**.',
        ],
        related: [
          'keep-the-window',
          'shortcut-does-nothing',
          'dock-and-menu-bar',
        ],
        words: 'disappeared lost hidden find missing invisible closed',
      },
      {
        slug: 'shortcut-does-nothing',
        label: 'The shortcut does nothing',
        question: 'Why does my shortcut do nothing?',
        answer:
          'Most often another app uses the same keys. Choose other ones in **Settings ▸ Shortcuts & Sound**.',
        steps: [
          'Open CoreLive from the Dock or from the Applications folder, and press [[⌘,]].',
          'Choose **Shortcuts & Sound** at the top. When the box below **Toggle shortcut** says “Click to set”, the shortcut is off.',
          'Click the box, and press other keys.',
        ],
        notes: [
          'One key alone, such as the right [[⌥]], needs a permission. Open __System Settings__, go to __Privacy & Security__, and allow CoreLive under __Accessibility__ and __Input Monitoring__. Then choose the key again in CoreLive.',
          '[[⌘/]] lists the keys you chose. It cannot tell whether another app uses them too.',
        ],
        related: [
          'open-from-any-app',
          'window-is-gone',
          'reference/mac-settings#shortcuts-sound-toggle-shortcut',
        ],
        words: 'hotkey broken not working keyboard conflict permission',
      },
      {
        slug: 'enter-starts-a-new-line',
        label: '⌘ Enter starts a new line',
        question: 'Why does ⌘ Enter only start a new line?',
        answer:
          'The category is marked **For notes**, and there nothing is finished. A file that you open gets such a category.',
        steps: [
          'To finish lines, choose another category in the menu above your writing.',
          'Or change this one. Choose **Manage categories…**, click the category, and turn off **For notes**.',
          'Press **Save**.',
        ],
        related: ['notes', 'finish-a-line', 'categories'],
        words: 'command enter not working finish complete',
      },
      {
        slug: 'not-saved',
        label: 'Not saved',
        question: 'What does “Not saved” mean?',
        answer:
          'CoreLive could not write your text to this Mac. The text is still in the window, so do not quit yet.',
        steps: [
          'Press **Not saved** at the top of the window.',
          'Press **Retry**.',
          'If it still says **Not saved**, press **Copy writing**, and paste the text into another app.',
          'Look whether your Mac has free space, and try again.',
        ],
        notes: [
          '**Copy unsaved categories** copies every note that is not saved, with the name of its category.',
        ],
        picture: 'attention',
        related: [
          'copy-of-my-writing',
          'needs-recovery',
          'where-is-my-writing',
        ],
        words: 'error lost disk full save failed problem',
      },
      {
        slug: 'needs-recovery',
        label: 'Recovery',
        question: 'What does “Your writing needs recovery” mean?',
        answer:
          'CoreLive could not open its file safely. The original files are still on your Mac.',
        steps: [
          'Press **Export files** first, so that you have a copy of everything.',
          'Press **Preview recovery copy**. You see the newest good copy and its date.',
          'Press **Use this copy**. Changes that are newer than the copy may be missing.',
        ],
        notes: [
          '**Preview recovery copy** appears only when there is a good copy. If you do not see it, keep the exported files and [report the problem](https://github.com/laststance/corelive/issues).',
        ],
        picture: 'recovery',
        related: ['not-saved', 'where-is-my-writing', 'copy-of-my-writing'],
        words: 'corrupt damaged broken crash restore lost data',
      },
      {
        slug: 'missing-in-dashboard',
        label: 'A line is missing',
        question: 'Why is a finished line missing in CoreLive Dashboard?',
        answer:
          'It is still waiting on your Mac, or this Mac is not connected with your account.',
        steps: [
          'Open **Settings ▸ Account**. It says how many lines wait, and when CoreLive last checked.',
          'When you see **Sign in** there, press it. When LiveEditor shows **Attention**, press that, and then **Sign in to sync completions**.',
          'Press **Sync details**. When a change needs a decision, choose which value to keep.',
          'In LiveEditor, press **Details**. A line that could not be sent stands there with the reason.',
        ],
        notes: ['Nothing is lost while a line waits. It is saved on your Mac.'],
        related: ['account', 'dashboard', 'reference/live-editor'],
        words: 'sync upload not showing offline waiting pending conflict',
      },
      {
        slug: 'chrome-does-not-add',
        label: 'Chrome cannot add a page',
        question: 'Why can’t Chrome add the page?',
        answer:
          'The small window of the extension says why. Here is what to do for each message.',
        points: [
          '“Open CoreLive and try again.” CoreLive could not start in time. Open it, and press the button again.',
          '“in CoreLive → Settings → Application.” The switch **Chrome extension** is off. Turn it on there.',
          '“Open a web page first.” You are on a page of Chrome itself, such as its settings.',
          '“This category is gone. Choose another one.” The category was deleted. Choose one from the list.',
          '“CoreLive did not answer. Press again; the page is added only once.” Press the button again.',
        ],
        related: [
          'chrome',
          'reference/mac-settings#application-chrome-extension',
        ],
        words: 'extension error browser not working',
      },
      {
        slug: 'agent-does-not-connect',
        label: 'The agent finds no CoreLive',
        question: 'Why does my AI agent not find CoreLive?',
        answer:
          'Most often the path in the command is wrong, or the agent was not restarted.',
        steps: [
          'Look whether CoreLive is in the Applications folder. The command points there.',
          `In Terminal, run \`ls ${AGENT_COMMAND}\`. When there is an error, install CoreLive again from [the download page](/download).`,
          'Compare the command in your agent with the one on [How do I connect an AI agent?](/help/ai-agents).',
          `Restart the agent, and ask it which CoreLive tools it has. There are ${TOOL_COUNT}.`,
        ],
        notes: [
          'CoreLive starts by itself in the background when the agent needs it.',
        ],
        related: ['ai-agents', 'reference/agent-tools'],
        words: 'mcp error not working server failed connection',
      },
    ],
  },
]
