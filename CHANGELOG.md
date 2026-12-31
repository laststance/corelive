# Changelog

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
