# Changelog

## [0.41.0] - 2027-01-02

### Fixed

- Letters that you type right after you choose another category, press **Open note**, or make or delete a category are all in the note that opens. Before, some of them could be lost.
- After you choose a category in the menu, a Japanese word that you begin at once is whole too. Before, its first letters could be lost.
- ⌘S right after you choose another note saves that note to its file. Before, it saved the one that was open before.
- You can type on while an AI agent reads or changes your notes, and while LiveEditor goes away. Before, letters that you typed at that moment could be lost.
- A line that an AI agent writes into an empty note stays when you begin to type there at the same moment.
- When an AI agent, Settings or the sync moves the category that you write in into another one, your last letters are saved there.
- When you finish several selected lines and choose another note at once, all of them are finished. Before, some stayed open.
- A line stays finished when you correct a letter below it right after ⌘Return, in a note with empty lines.
- When your Mac cannot save, and the window of LiveEditor has to start anew, it still has the unsaved letters of every note. Before, it had only those of one.
- Letters that you type into the name of a category while it is being saved keep the form open. Before, it closed, and they were gone.
- CoreLive that you started from Terminal also saves your writing when you press Control+C twice, or close the Terminal window.
- CoreLive no longer asks which version of a finished line to keep when both are the same.

### Known faults

- **Edit ▸ Undo** does nothing right after ⌘Return; ⌘Z works ([#341](https://github.com/laststance/corelive/issues/341)).
- When you correct a finished line and then press **Undo** in Details, the old words come back in a line of their own ([#399](https://github.com/laststance/corelive/issues/399)).
- When you type into a line in the same moment in which Undo opens it, the line can stay struck without its record. Its words stay ([#407](https://github.com/laststance/corelive/issues/407)).
- When you undo a line on one Mac, and another Mac has moved it or corrected its time meanwhile, the Undo wins without a question ([#364](https://github.com/laststance/corelive/issues/364)).
- When you delete a category right after you finished its last line, and type at once, the new line can stand higher up in the other note. All its letters are there ([#480](https://github.com/laststance/corelive/issues/480)).
- With an input method such as Japanese, the first letters can be lost when you begin to type at once after you press **Create** or **Open note**: within about 0.1 seconds after a click on **Create**, and within about 0.02 seconds after the others ([#481](https://github.com/laststance/corelive/issues/481)).
- When you press the small balloon that macOS shows beside an emoji candidate, Japanese words do not arrive any more until you start CoreLive again. Chrome does the same ([#482](https://github.com/laststance/corelive/issues/482)).

## [0.40.0] - 2027-01-02

### Changed

- Website: the start page, the download page and the help show one thing first: a large title with its action. The note to try is a window, with today and the year in it.

### Fixed

- A new subcategory keeps its note, and stays in the list, when its main category was moved into another one on the website or on another Mac meanwhile.
- A category that you delete on one Mac stays when it has got another name or place elsewhere since.
- CoreLive asks for another name when two categories would become one by accident.
- Writing in a category that was deleted on the website is always in the list. Before, it could stand where no list showed it, when its main category was moved meanwhile.
- A finished line stands in the same category on the Mac and on the website after a deleted category comes back.
- **Open config.json** works also when you have not changed a setting yet.
- **Settings ▸ Daily lines** names the category that gets your lines now, also after you deleted the one from before. Escape does not close the window over lines that are not saved.
- A category with the name of another one in the same place is refused also when only the capitals differ.
- **Help** is there in a narrow Settings window too.
- Website: on a phone, **Finish the line** on the start page no longer moves the page, and a double click no longer takes the finished line back.

### Known faults

- Letters that you type while another note opens are lost. That takes about a tenth of a second, and longer on a busy Mac ([#453](https://github.com/laststance/corelive/issues/453)).
- **Edit ▸ Undo** does nothing right after ⌘Return; ⌘Z works ([#341](https://github.com/laststance/corelive/issues/341)).
- When you correct a finished line and then press **Undo** in Details, the old words come back in a line of their own ([#399](https://github.com/laststance/corelive/issues/399)).
- When you type into a line in the same moment in which Undo opens it, the line can stay struck without its record. Its words stay ([#407](https://github.com/laststance/corelive/issues/407)).
- When you undo a line on one Mac, and another Mac has moved it or corrected its time meanwhile, the Undo wins without a question ([#364](https://github.com/laststance/corelive/issues/364)).

## [0.39.0] - 2027-01-01

### Added

- **Finish the Line** in the Edit menu.
- The search in **Details** also finds all lines of a category by its name, and it is always there.

### Changed

- The line below the note speaks about the line with the caret. In a finished line it says when you finished it, also days later, and **Undo** stays there as long as you do. A click on the check mark brings you there.
- After **Undo** in **Details** or **Your year**, the row stays in its place. It says where the line is open again, and **Finish again** is in the place of Undo. A double-click no longer opens two lines.
- **Change category** is a menu on the row, with the current category checked.
- The first finished line leads to **Your year**, where it is.
- What an AI agent opens stays behind the window you use and never takes the keyboard. Before, it came to the front, and the next letters went into it.
- **Settings** stays open until you close it. Before, it went away when you turned **Show in Dock** off, opened the help, signed in or clicked another app. It does not cover other apps.
- The setting **Show Undo for** is gone, because **Undo** no longer goes away by itself. **Clear delay** works without it.
- **⋯** and **Help ▸ Keyboard Shortcuts** list the same keys, with ⌘ return first.
- The menu of categories starts on the category that is open.

### Fixed

- Letters that you type after you close ⋯ or the menu of categories go into the note again, at the same place. Before, they were lost, and a space opened the menu again.
- The category menu of the note, and **Change category** in Details, take every letter that you type when you close them and open them again at once. Before, the letters went nowhere. Escape and then Enter in **Change category** moves no line any more.
- Categories that you change without a connection arrive on the website as you left them.
- A new category with the name of an old one keeps its note when the old one goes inside it.
- **Undo** in Details says when it had to write your words in a new line, because the note no longer had the line as you finished it.
- When the page of LiveEditor breaks down while you look at it, it comes back by itself. Before, the window stayed gray.
- CoreLive quits when macOS or `kill` asks it to, with your writing saved, also at a second `kill`. Before, it ignored that.
- The page to sign in is not covered by LiveEditor with **Keep on top** any more.
- **Hide when switching apps** brings LiveEditor back also when Settings is open.
- Website: a wrong address says what to do at once, also on a slow connection, and a link that waits for the connection can be given up with **Cancel**.
- Website: when you sign in or sign up, the check for a person and the words about a long wait stand at the button that you pressed. Somebody who signs in with Google without an account reads that there is none yet. A password manager saves a new password for the right account.
- Website: the search of the help, the search of the Journal and the filter of the reference pages keep every letter that you type while something still loads, closes or reaches the address.
- CoreLive Dashboard: a day opens with the lines of the category that you chose, and one click shows all of them. A category that you click without a connection says that it waits. One that could not be saved says what is left to do, and a link to a category that is gone says so.

### Known faults

- Letters that you type while another note opens are lost. That takes about a tenth of a second, and longer on a busy Mac ([#453](https://github.com/laststance/corelive/issues/453)).
- **Edit ▸ Undo** does nothing right after ⌘Return; ⌘Z works ([#341](https://github.com/laststance/corelive/issues/341)).
- When you correct a finished line and then press **Undo** in Details, the old words come back in a line of their own ([#399](https://github.com/laststance/corelive/issues/399)).
- When you type into a line in the same moment in which Undo opens it, the line can stay struck without its record. Its words stay ([#407](https://github.com/laststance/corelive/issues/407)).

## [0.38.0] - 2027-01-01

### Added

- CoreLive is ready for its extension in the Chrome Web Store, which comes later. An extension that you added from the folder goes on working.
- When the small window in Chrome cannot add a page, **Help** below the message leads to the page about it. It also says when CoreLive is older than the extension.
- **Undo** beside a category that you deleted in **Settings ▸ Categories** brings it back with its note, its place and its subcategories. It is there until you make another change, open another section or close Settings. The message says where the writing, the subcategories and **Daily lines** go.
- The search of Settings knows everyday words, such as "theme", "hotkey", "launch" and "mute". It names the setting, goes to it and marks it for a moment. It is in a narrow window too.
- Each section of Settings has a link to its article in the help.
- **Cancel** in **Settings ▸ Daily lines** brings back the saved list.

### Changed

- **Settings** has eight sections in place of thirteen. **General** has what was in Application, Updates and Advanced, **Appearance** has the font, its size, the text color and the opacity of the window too, **LiveEditor** has Finished lines, and **Connections** has the AI agents and Chrome. Help stands at the lower left.
- In **Appearance** every setting has its name at the left and its control at the right. The palettes stand in a list, and the text color **Muted** is called **Soft**.
- A category that you make in Settings leaves LiveEditor at your note. **Open it** beside the message goes to the new one.
- **Sync details** is only there when this Mac has an account.
- **Settings ▸ Connections** says that a connected AI agent also reads the lines that you added from Chrome, and may send what it reads to the company that runs its model. It says so above the switch for Chrome too.
- The small window in Chrome says from the start that a page goes to your finished lines in CoreLive, and that AI agents that you connect there can read it.

### Fixed

- A changed form of a category stays open until **Save** or **Cancel**. Before, **Edit** on another category threw the change away. The list of sections says "Not saved" until then.
- After keys that cannot be the shortcut, the button waits for other ones. Before, it had stopped, and Escape closed Settings.
- ⇧ with a letter can no longer become the shortcut. It would have taken the capital letter away from every app.
- A text color of your own that is hard to read in dark mode says so in light mode already, when CoreLive follows your Mac.
- A click on the name of a setting near the upper edge no longer moves the page ([#383](https://github.com/laststance/corelive/issues/383)).
- A screen reader says the value of a slider with its unit.
- ⌘Z and ⇧⌘Z leave a finished line alone that is only selected. Before, **Undo** in Details could not open it any more. A line whose words stand in the note twice can still have this.
- When another app moves the lines of a file that a note is linked to, every line stays. Before, one of two lines with the same words could go away with the next letter that you typed, and then from the file with ⌘S.

### Known faults

- Right after ⌘Return, **Edit ▸ Undo** and **Edit ▸ Redo** do nothing for the finished line. ⌘Z and ⇧⌘Z work ([#341](https://github.com/laststance/corelive/issues/341)).
- When you correct the words of a finished line and then press **Undo** in Details, the words as you finished them come back in a line of their own, and the corrected line stays struck ([#399](https://github.com/laststance/corelive/issues/399)).
- When you type into a line in the same moment in which Undo opens it, the line can stay struck without its record. Its words stay ([#407](https://github.com/laststance/corelive/issues/407)).

## [0.37.1] - 2027-01-01

### Fixed

- When you deleted a category and made a new one with the same name while your Mac was offline, the new one went away with its note at the next sync. Now it keeps its note and its finished lines. The same is true when you gave the old one another name.
- After that, CoreLive could not open your notes any more. The same happened when the website deleted the category that was open into one that you had deleted on your Mac. CoreLive opens your notes again now, with General. All other notes and all finished lines are there. The note of the category that went away is only there when you closed CoreLive right after it happened: then the category is back, with its note.

## [0.37.0] - 2027-01-01

### Added

- **Settings** is a window of its own beside LiveEditor and stays there, so you see what a setting does. It has a search (⌘F), a sentence for each section, and **Chrome** and **Help** as sections. Each setting that you changed has its own **Reset**.
- **Details** lists all finished lines in one list that grows while you scroll. ⌘F searches it, and **View ▸ Details** (⌘D) opens it.
- **System** under **Mode** works with every palette.
- **Options and help** (⋯) leads to the help.

### Changed

- An update does not ask in a window any more. LiveEditor says it in one line above the save status, with **Download** and then **Restart**, when you have not typed for 5 seconds. **Settings ▸ Updates** has the same buttons, and the menus name the new version. **Check for Updates...** opens that page, and also says so when you have the newest version. Updating **to** this version still shows the old windows once more.
- CoreLive says that it is in alpha, beside its name and behind its version: it changes often, and a new version can work differently. Your notes stay in a file on your Mac. The About window and the help say what it means.
- Times follow the clock of your Mac, with 12 or 24 hours.
- **New Task** in the File menu is **New Line**, and **Hide app icon** is **Show in Dock**.
- AI agents have `open_exp`, which opens EXP+ in the browser. The five tools for Skill Tree are gone, because EXP+ counts each finished line in its category by itself. An agent has 98 tools. Start a running session of your agent again after the update, so that it gets the new list.

### Fixed

- After **Open note** in Details, Escape or **Back to note** no longer leads to the old note for a moment, where the next letter replaced what was selected.
- Words that you type right after ⌘Return stand on the next line, also when the Mac is slow. Before, they could join the line that was just finished, and its mark went away.
- ⇧⌘Z and **Finish again** finish the line that Undo opened, with its time and its category. Before, a line with the same words could get them when the keys came fast, and a time that an agent had corrected went back to the old one.
- **Undo** in Details no longer writes a line a second time after you split and joined it, or cut and pasted it. When CoreLive cannot tell which line it is, it changes nothing and says so.
- When you write on after a finished line and the note has no room for it, the note stays as it is. Before, an empty line took the last place.
- The window of an update took the keys of somebody who was writing: letters were lost, and the return key downloaded the update and then restarted CoreLive.
- On an account that may not change the Applications folder, macOS asked for a password at the end of the download, and the letters of somebody who was writing went into its field. It asks after the click on **Restart** now.
- **Restart** comes only when macOS has unpacked the new version and checked it. Before, a restart a moment too early closed the note and waited.
- A list in **Settings ▸ Daily lines** that waits for **Save** is still there after a restart.

### Known fault

- Right after ⌘Return, **Edit ▸ Undo** and **Edit ▸ Redo** do nothing for the finished line. ⌘Z and ⇧⌘Z work ([#341](https://github.com/laststance/corelive/issues/341)).

## [0.36.0] - 2027-01-01

### Added

- **Compact Header** in Settings ▸ LiveEditor makes the row of buttons above the note lower, 37 px in place of 49, so the note has more room. The text keeps its size. It is off until you turn it on.

### Changed

- With an account, the line about CoreLive Dashboard below the note shows only when it has news: when finished lines wait to be sent, or when you have to sign in again. "Synced with CoreLive Dashboard" and "Syncing…" are gone.

### Fixed

- A Mac with a connection no longer says "Offline" when a finished line waits for your decision, and "Offline" no longer blinks at each new try.
- One broken switch in the settings no longer makes all your notes unreadable. The switch goes back to its first value.

## [0.35.0] - 2027-01-01

### Added

- When the account that this Mac is connected to was deleted on corelive.app, **Settings ▸ Account** says so, and the Mac can connect another account. Your notes and finished lines stay on the Mac. Nothing goes to the new account before you press **Connect this Mac**.

### Fixed

- Text that you dictate right after a finished line stands whole on the next line. Before, the next letters that you typed landed inside its last word, or the text became a part of the finished line.
- **Retry** on the screen for a damaged file with your notes works.
- When your login shell does not answer, **Settings ▸ AI agents** no longer writes to a settings folder that may not be the one of your agent, and says so. Before, it could say that an agent is connected when it was not.
- The command for an agent that is not in the list has quotes when its path needs them.
- The Chrome extension says "finished lines", like the rest of CoreLive.

## [0.34.0] - 2027-01-01

### Added

- **Your year** in LiveEditor shows every day of the last 365 days with its finished lines. It works without an account and without a connection. Click a day to read its lines.
- **Settings ▸ AI agents** connects Claude Code, Codex, Gemini CLI, Antigravity CLI and Devin CLI with one press. It uses the agent's own command and shows whether the connection works.
- CoreLive runs from the window of the DMG and from Downloads. After the first finished line it offers **Move to Applications**, copies itself and opens again with the same text.
- **Details** lists the finished lines by day and has a search. After an Undo, **Finish again** gives the line its old time back.
- ⌘Z and ⇧⌘Z undo and redo a finished line, also several lines at once.
- When CoreLive cannot open the file with your notes, it shows what the recovery copy holds before you use it, and **Show in Finder** opens the folder.
- Finished lines on corelive.app: today comes first, a phone shows the whole year, and arrows go to earlier years. **Settings** there has all finished lines as a text file and **Delete account**.

### Changed

- The note fills the window. A check mark stands in front of a finished line instead of `- [x]`; the text itself is the same. When you type after a finished line, a new line starts.
- Opacity and **Follow Spaces** (now **Show on all desktops**) moved into the ⋯ menu and to Settings ▸ LiveEditor. **Clear finished lines** has a section of its own in Settings, and so have the daily lines.
- Settings has ten sections at the left and opens where you left it.
- After a restart the caret stands where it was.
- In a new installation nothing shines through LiveEditor. The opacity that you have stays.
- CoreLive looks for updates only in the Applications folder, because it cannot update itself anywhere else.

### Fixed

- Several Undos put lines back in their old order.
- Letters that you type while CoreLive quits are not lost.
- Logging out of corelive.app also removes the copy of the finished lines that the browser keeps for a faster start.

## [0.33.0] - 2026-12-31

### Added

- Open a text file with File ▸ Open File… (⌘O), and save a note to a file with ⌘S. The line under the note says whether the file has the newest text. When another app changed the file, CoreLive asks before it writes.
- Mark a category **For notes** to write freely in it. ⌘ Enter starts a new line there and completes nothing, and Markdown headings, bold text, code and links are highlighted.
- **Daily lines** in Settings ▸ LiveEditor adds the lines you want every day to a note, once a day.
- Undo a finished task at any time from Details, also after a restart or a sync.
- Move a finished task to another category with **Change category** in Details.
- **Hide when switching apps** in Settings ▸ LiveEditor puts LiveEditor away when you click another app or the desktop. It is off by default.
- Add the page you just read in Chrome to your finished tasks, from the toolbar or with ⌥⇧K. Turn on **Chrome extension** in Settings ▸ Application. The [help](https://www.corelive.app/help/chrome) has the setup.
- AI clients get three more tools: mark a category for notes, hide LiveEditor when switching apps, and move a finished task. There are 102 now.
- Skill Tree on corelive.app starts with your own categories. You can add, rename and remove skills.

### Changed

- **Hide Others** has no keyboard shortcut any more. The menu item stays.
- ⌘, opens Settings. **Help ▸ Keyboard Shortcuts** lists the keys of the menu and the ones you chose for LiveEditor.
- The update window follows the theme you chose.
- The heatmap on corelive.app uses all its colors in a normal year, works with the arrow keys and shows exactly the last 365 days. Pages load less than half of the scripts they loaded before.

### Fixed

- A long category name no longer stops all saving until CoreLive starts again.
- Pressing **Create** twice after a lost answer makes one category.
- A task that was changed on two Macs keeps both versions until you choose one.
- Settings switches that cannot be saved go back and say so. **Start at Login** shows what macOS answers.
- A change that was refused no longer says that your writing was not saved.
- The keyboard focus is clearly visible in every theme.
- An open Dashboard shows a time or title that you corrected on the Mac without a reload.

Older versions are on the [releases page](https://github.com/laststance/corelive/releases).
