import { CATEGORY_COLORS } from '@corelive/desktop-contract/category'
import { THEME_FAMILY_LABEL } from '@corelive/live-editor/themes'

import type { ReferencePage } from '../types'

/** Every setting, menu item and button of CoreLive Dashboard. */
export const DASHBOARD: ReferencePage = {
  slug: 'dashboard',
  picture: 'dashboard-parts',
  title: 'CoreLive Dashboard',
  text: 'CoreLive Dashboard runs in the browser and shows what you finished on your Macs.',
  unit: ['setting or button', 'settings and buttons'],
  groups: [
    {
      title: 'The list on the left',
      entries: [
        {
          name: 'Your name',
          mark: 1,
          covers: ['Account'],
          text: 'Opens the menu of your account.',
          fromData: ['AppSidebar.tsx: user?.firstName'],
        },
        {
          name: 'Dashboard',
          text: 'Opens the page with today, the journal and your year.',
        },
        {
          name: 'Journal',
          text: 'Jumps to the list of your finished lines.',
        },
        {
          name: 'Skill Tree',
          text: 'Opens the page that sorts your finished lines into skills.',
        },
        {
          name: 'A category in the list',
          covers: [],
          text: 'Shows the finished lines of that category, with those of the categories inside it. “Activity” then counts only these.',
          fromData: ['Category.tsx: category.name'],
        },
        {
          name: '+',
          covers: ['Add category'],
          text: 'Opens a small form for a new category.',
        },
        {
          name: 'Manage categories',
          mark: 2,
          text: 'Opens the window with all categories.',
        },
        {
          name: 'The button beside your name',
          covers: ['Toggle Sidebar'],
          text: 'Hides the list, or shows it again. [[⌘B]] does the same.',
        },
        {
          name: 'Skip to content',
          text: 'Appears when you press [[tab]] once. It jumps past the list.',
        },
      ],
    },
    {
      title: 'The menu of your account',
      text: 'It opens from your name at the top left.',
      entries: [
        {
          name: 'Settings',
          text: 'Opens the settings of CoreLive Dashboard. It is also at the end of the list on the left.',
        },
        {
          name: 'Theme',
          text: 'The same choices as in Settings, without leaving the page.',
        },
        {
          name: 'Help',
          covers: [
            'Help',
            'What is a finished line?',
            'How do finished lines get here?',
            'Why do my lines not arrive?',
            'How do I change or undo a finished line?',
            'What do the colors mean?',
            'Is something missing or broken?',
            'Search all help',
            'More about Skill Tree',
            'More about your account',
            'What do the numbers beside the categories count?',
            'What does the ring in some days mean?',
            'How do I rename, move or delete a category?',
            'What happens to the lines of a deleted category?',
            'Where are earlier years, and the last days?',
            'What does Search look at?',
            'How do I add a second Mac?',
            'What happens when I delete the account?',
            'What is Skill Tree?',
            'What is Year in review?',
            'What is a skill?',
            'Where do the skills come from?',
            'How do lines get into a skill?',
            'Why do some lines stay without a skill?',
            'How do I change a skill?',
            'What do the colors of the circles mean?',
            'Can I take that back?',
            'Where are the settings of LiveEditor?',
            'How does the website follow light and dark?',
            'How do I change my password or my address?',
            'Can I take my finished lines with me?',
          ],
          text: 'Answers the most common questions about the page, and lists the keys. Click a question to read its answer. Two links lead to the full help: one about this page, and **Search all help**. The button **Help** at the top of each page and the key [[?]] do the same.',
        },
        {
          name: 'Sign out',
          text: 'Ends the sign-in in this browser. Nothing is deleted.',
        },
        {
          name: 'Get CoreLive for Mac',
          covers: ['Get CoreLive for Mac', 'CoreLive for Mac'],
          text: 'Opens the download of CoreLive for Mac.',
        },
      ],
    },
    {
      title: 'Today and your year',
      entries: [
        {
          name: 'Write a line in CoreLive',
          text: 'Opens LiveEditor on this Mac. You write there, and each line that you finish shows up here when the Mac is connected. On a PC the button says where to write. A phone does not have it.',
          words: 'new add create',
        },
        {
          name: 'Search',
          mark: 3,
          text: 'Goes to the journal, with the search field ready. [[/]] does the same.',
        },
        {
          name: 'Show all',
          text: 'Opens today with all of its lines. It appears when today has many.',
        },
        {
          name: 'A day in Activity',
          mark: 4,
          covers: [],
          text: 'Opens the day with its finished lines. Point at it to see how many there are.',
          fromData: [
            'HeatmapGrid.tsx: `${formatCalendarDay(day)}, ${count ? describeDayCount(count) : nameEmptyDay(day)}`',
          ],
        },
        {
          name: 'Earlier year',
          text: 'Shows the 365 days before these. The button is there when you have lines that are older.',
        },
        {
          name: 'Later year',
          text: 'Goes back to the newer days.',
        },
        {
          name: 'Year in review',
          covers: ['Year in review', 'New: Year in review'],
          text: 'Shows how many lines you finished in the year, on how many days, and your largest categories. It is beside “Activity” in December, and in January for the year before. “New” stands before it until you open it once.',
        },
        {
          name: 'Why do my lines not arrive?',
          text: 'Appears when your Mac has sent no line for more than 7 days. It opens the answer in **Help**.',
        },
        {
          name: 'Open that day',
          text: 'Opens the last day with a finished line, or the fullest day in **Year in review**.',
        },
      ],
    },
    {
      title: 'Your last days',
      text: 'They take the place of your year when you click **30 days** or **7 days**.',
      entries: [
        {
          name: 'Year, 30 days, 7 days',
          covers: ['Days to show'],
          text: 'What “Activity” shows: the year as days in color, or the last days as bars. This browser keeps your choice.',
          choices: ['Year', '30 days', '7 days'],
          starts: 'Year',
        },
        {
          name: 'All categories beside Activity',
          covers: ['All categories'],
          text: 'Goes back from one category to all of them. It is there while the page shows one category.',
        },
        {
          name: 'A bar of the chart',
          covers: [],
          text: 'Opens that day.',
          fromData: ['DailyCompletionsChart.tsx: Bar'],
        },
        {
          name: 'Rest day',
          text: 'A day without a finished line in the chart. Click it to open the day.',
          fromData: ['DailyCompletionsChart.tsx: name'],
        },
        {
          name: 'The list of days',
          covers: ['Day to view'],
          text: 'Chooses a day of the chart without the mouse.',
          fromData: ['ActivityDaySelector.tsx: formatCalendarDay(date)'],
        },
        { name: 'Open day', text: 'Opens the chosen day.' },
        {
          name: 'A category with its number',
          covers: ['Show these lines in the Journal'],
          text: 'Shows the lines of that category from these days in the journal. The small arrow beside the number shows how it is made up from the categories inside.',
          fromData: ['CategoryTotalChip.tsx: category.name'],
        },
        {
          name: '✕ on the Sunday recap',
          covers: ['Dismiss the Sunday recap until next week'],
          text: 'Closes the short summary that appears on Sundays.',
        },
      ],
    },
    {
      title: 'An open day',
      entries: [
        {
          name: 'The arrow to the left',
          covers: ['Previous day'],
          text: 'Opens the day before. [[K]] does the same.',
        },
        {
          name: 'The arrow to the right',
          covers: ['Next day'],
          text: 'Opens the day after. [[J]] does the same.',
        },
        {
          name: 'Copy as text',
          text: 'Copies the lines with their times and categories, ready to paste anywhere. In an open day, it takes the lines of that day. In the journal, it takes all lines that the search and the lists beside it leave.',
          words: 'clipboard report share',
        },
        {
          name: 'Save as image',
          text: 'Saves the day as a picture on your computer.',
          words: 'share picture png',
        },
        {
          name: 'Show the lines in the image',
          covers: [
            'Show the lines in the image',
            'Show the first 6 lines in the image',
          ],
          text: 'Puts the words of your first six lines on the picture. Without it, the picture has the day, the number of lines, and the name of a category that has more than half of them.',
          starts: 'Off',
        },
      ],
    },
    {
      title: 'The journal',
      entries: [
        {
          name: 'The search field',
          covers: ['Search finished lines'],
          text: 'Finds finished lines by the words in them. If you type several words, it finds the lines that have all of them, in any order. Click **Search** to start, or choose a period or a category.',
        },
        {
          name: 'All time',
          covers: ['All time', 'Filter finished lines by period'],
          also: [
            'This week',
            'This month',
            'This year',
            'Last 30 days',
            'Custom range',
          ],
          text: 'Shows only the finished lines of a period. The button then has its name.',
        },
        {
          name: 'CoreLive for Mac in the text above',
          covers: [],
          text: 'Opens LiveEditor on this Mac. In its **Details** you change or undo a finished line.',
        },
        {
          name: 'The arrow in the calendar',
          covers: ['Back to period choices'],
          text: 'Leaves the calendar of a custom range.',
        },
        {
          name: 'The calendar',
          covers: [],
          text: 'Click the first day, and then the last one. The arrows at its top go to another month.',
          fromData: ['CompletedDateRangePicker.tsx: Calendar'],
        },
        { name: 'Apply range', text: 'Uses the two days you chose.' },
        {
          name: 'All categories',
          covers: ['Filter finished lines by category'],
          text: 'Shows only the finished lines of a category.',
          choices: ['All categories'],
          starts: 'All categories',
          isOnlyPrompt: true,
          fromData: [
            'CompletedTodosFilters.tsx: hierarchy.paths.get(category.id)',
          ],
        },
        {
          name: 'Include subcategories',
          text: 'Adds the finished lines of the categories inside the chosen one.',
          starts: 'On',
        },
        {
          name: 'Clear filters',
          text: 'Shows all finished lines again.',
        },
        {
          name: 'Show the category',
          text: 'Appears when no line has your word, but a category has that name. It shows the lines of that category.',
        },
        {
          name: 'Search everywhere',
          text: 'Appears when a period or a category has no line with your word. It searches in all lines.',
        },
        {
          name: 'Show all in',
          text: 'Appears when you chose a category together with a period or a word. It shows all lines of that category.',
        },
        {
          name: 'Open this day',
          text: 'Is beside each day of the journal. It opens that day.',
        },
      ],
    },
    {
      title: 'Categories',
      text: 'Click **Manage categories**, and then a category. Everything about it opens in its place.',
      entries: [
        {
          name: 'New category',
          text: 'Opens an empty form.',
        },
        {
          name: 'Name',
          text: 'The name of the category, up to 30 characters.',
        },
        {
          name: 'Color',
          covers: CATEGORY_COLORS.map((color) => `Select ${color} color`),
          text: 'The color of the dot before the name.',
        },
        {
          name: 'Inside',
          text: 'Puts the category inside another one. There are two levels.',
          choices: ['Top level'],
          isOnlyPrompt: true,
          fromData: ['CategoryCreationForm.tsx: category.name'],
        },
        {
          name: 'Create',
          covers: ['Create', 'Add'],
          text: 'Makes the category.',
        },
        {
          name: 'Add subcategory',
          text: 'Makes a category inside this one.',
        },
        {
          name: 'Edit',
          text: 'Changes the name, the color and the place of a category. General only gets another color.',
        },
        { name: 'Save', text: 'Saves the name, the color and the place.' },
        {
          name: 'Delete',
          text: 'Deletes a category. First you choose where its finished lines go. **Undo** brings it back with its lines. A Mac that has synced in between goes on showing its older lines in the other category.',
        },
        {
          name: 'Move finished lines to',
          text: 'The category that gets the finished lines.',
          fromData: [
            'CategoryDeletion.tsx: getCategoryPath(candidate, categories)',
          ],
        },
      ],
    },
    {
      title: 'Settings',
      text: 'The theme belongs to your account, so it is the same in every browser.',
      entries: [
        {
          name: 'Mode',
          text: 'Light, dark, or the same as your computer. Every palette has a light and a dark version, so System works with each.',
          choices: ['Light', 'Dark', 'System'],
          starts: 'System',
        },
        {
          name: 'Palette',
          text: 'The colors of the pages and of the days in Activity.',
          choices: Object.values(THEME_FAMILY_LABEL),
          starts: 'Default',
        },
        {
          name: 'Undo',
          text: 'Takes back what stands beside it: the last change of a category, or the theme that you chose here. Changes of categories go back one after the other.',
        },
        {
          name: 'Try again',
          text: 'Sends a theme once more that could not be saved.',
        },
        {
          name: 'Manage account',
          text: 'Opens your email address, your password, and the devices where you are signed in.',
          words: 'password email security',
        },
        {
          name: 'Download as text',
          text: 'Saves one text file with every finished line, its day, time and category.',
          words: 'export download backup',
        },
        {
          name: 'Cancel',
          text: 'Stops a download that is under way. Nothing is saved.',
        },
        {
          name: 'Delete account',
          text: 'Deletes the account with the finished lines, categories and skills in it. First you type a word to confirm. What is on your Macs stays there.',
        },
        {
          name: 'The field in that window',
          covers: ['Type'],
          text: 'Type `delete` here, and the button works.',
        },
        {
          name: 'Privacy',
          text: 'Opens the page that says what the account keeps, and for how long.',
        },
        {
          name: 'Single keys',
          text: 'Turns the keys [[/]], [[?]], [[J]] and [[K]] on or off in this browser. Turn them off when you dictate to your computer.',
          starts: 'On',
        },
        { name: 'Show all keys', text: 'Opens **Help** at the list of keys.' },
        {
          name: 'Check again',
          also: ['Checking…'],
          text: 'Asks once more whether a Mac sends lines to this account. It appears when that could not be checked.',
        },
        {
          name: 'Open CoreLive',
          text: 'Opens LiveEditor on this Mac. It appears on a Mac when a Mac sends lines to this account.',
        },
      ],
    },
    {
      title: 'Skill Tree',
      text: 'This page sorts your finished lines into skills.',
      entries: [
        {
          name: 'Make a skill for each category',
          text: 'Appears while you have no skills. It makes one for every category.',
        },
        {
          name: 'finished lines without a skill',
          also: ['finished line without a skill'],
          text: 'Opens the list of these lines. The button says how many there are.',
        },
        { name: 'Add skill', text: 'Makes a new skill.' },
        {
          name: 'Add all by category',
          text: 'Puts each finished line without a skill into the skill of its category: the one with its name, or the one that started from it and got another name. If there is none, the skill of the category above counts.',
        },
        {
          name: 'Undo add all',
          text: 'Takes the lines out of the skills again. It leaves lines alone that you moved since.',
        },
        {
          name: 'A skill',
          covers: [],
          text: 'Opens its finished lines. Its color is stronger when it has more of them.',
          fromData: [
            'SkillNodeCircle.tsx: node.name',
            'SkillMenu.tsx: skill.name',
          ],
        },
      ],
    },
    {
      title: 'An open skill',
      entries: [
        {
          name: 'A line in the skill',
          covers: [],
          text: 'Check it, and then press one of the buttons above.',
          fromData: ['NodePopover.tsx: todoTextById.get(todoId)'],
        },
        { name: 'Check all', text: 'Checks all lines of the skill.' },
        { name: 'Uncheck all', text: 'Checks none of them.' },
        {
          name: 'Move to…',
          covers: ['Move to…', 'Move to another skill'],
          text: 'Moves the checked lines to another skill. The small button beside a line moves only that one.',
        },
        {
          name: 'New skill…',
          text: 'Is at the end of the list of skills. The new skill gets the lines that you move.',
        },
        {
          name: 'Take out',
          covers: ['Take out', 'Take out of'],
          text: 'Takes the checked lines out of the skill. They are not deleted.',
        },
        {
          name: 'Add lines',
          text: 'Opens the list of lines without a skill, with this skill chosen.',
        },
        { name: 'Rename', text: 'Changes the name of the skill.' },
        { name: 'Move', text: 'Puts the skill inside another one.' },
        {
          name: 'Inside',
          text: 'The skill that holds this one.',
          choices: ['On its own'],
          isOnlyPrompt: true,
          fromData: ['SkillNameDialog.tsx: n.name'],
        },
        {
          name: 'Remove',
          covers: ['Remove', 'Remove skill'],
          text: 'Removes the skill. Its lines have no skill again, and the skills inside it stand on their own.',
        },
      ],
    },
    {
      title: 'Finished lines without a skill',
      entries: [
        {
          name: 'The search field',
          covers: ['Search finished lines without a skill'],
          text: 'Finds a line by a word in it or by its category.',
        },
        {
          name: 'A line in the list',
          covers: [],
          text: 'Check it, or drag it onto a skill with the mouse. Hold [[⇧]] to check all lines in between.',
          fromData: ['UnassignedTaskRow.tsx: task.text'],
        },
        {
          name: 'Uncheck',
          text: 'Unchecks all lines. The button says how many are checked.',
        },
        {
          name: 'Skill',
          text: 'The skill that gets the checked lines.',
          choices: ['New skill…'],
          isOnlyPrompt: true,
          fromData: ['UnassignedTasksPanel.tsx: skill.name'],
        },
        {
          name: 'Add a skill first',
          text: 'Appears while you have no skills. It makes one.',
        },
        {
          name: 'Add finished lines',
          covers: ['Add finished lines', 'Add finished line'],
          text: 'Puts the checked lines into the skill.',
        },
        { name: 'Show more', text: 'Loads older lines.' },
        {
          name: 'Search again',
          text: 'Appears when the search did not work.',
        },
        {
          name: '✕ on the list',
          covers: ['Close finished lines without a skill'],
          text: 'Closes the list.',
        },
      ],
    },
    {
      title: 'On every page',
      isRare: true,
      entries: [
        {
          name: 'Cancel',
          also: ['Close'],
          text: 'Closes a form without a change.',
        },
        {
          name: 'Retry',
          covers: [
            'Retry activity',
            'Retry all',
            'Retry categories',
            'Retry day details',
            'Retry journal',
            'Retry loading more',
            'Retry Skill Tree',
            'Retry today',
          ],
          text: 'Loads again what could not be loaded.',
        },
        {
          name: 'Try again',
          text: 'Appears when a page could not be shown. It draws the page again.',
        },
        {
          name: 'Go to Dashboard',
          covers: ['Go to Dashboard', 'Go to Skill Tree', 'Start page'],
          text: 'Leaves a page that could not be shown.',
        },
        {
          name: 'What you can do',
          covers: [
            'What you can do',
            'What can I do when a page does not open?',
            'Are my finished lines safe?',
            'More about a page that does not open',
          ],
          text: 'Explains on a page that could not be shown what helps, and what is safe.',
        },
        {
          name: 'The links around a page that could not be shown',
          covers: [
            'CoreLive',
            'Download',
            'Sign in',
            'Questions',
            'All versions',
            'Source code',
            'Report a problem',
            'Laststance.io',
            'Skip to the text',
          ],
          text: 'When the Dashboard itself could not open, the message has the header and the footer of the website. They lead to the public pages.',
        },
        {
          name: 'Write to us on GitHub',
          covers: ['Write to us on GitHub', 'Report it on GitHub'],
          text: 'Opens a new report in the public list of problems.',
        },
      ],
    },
  ],
}
