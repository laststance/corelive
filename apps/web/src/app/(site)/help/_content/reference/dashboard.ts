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
          text: 'Opens the page with today, your year, your last days and the journal.',
        },
        {
          name: 'Journal',
          text: 'Jumps to the list of all finished lines.',
        },
        {
          name: 'Skill Tree',
          text: 'Opens the page with your skills. It holds only tasks from the old web to-do list.',
        },
        {
          name: 'A category in the list',
          covers: [],
          text: 'Shows the finished lines of that category, with those of the categories inside it.',
          fromData: ['Category.tsx: category.name'],
        },
        {
          name: '+',
          mark: 2,
          covers: ['Add category'],
          text: 'Opens a small form for a new category.',
        },
        {
          name: 'Manage categories',
          mark: 3,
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
          text: 'Answers the most common questions about the page, and lists the keys. The button **Help** at the top of each page and the key [[?]] do the same.',
        },
        {
          name: 'Log out',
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
          name: 'Search',
          mark: 4,
          text: 'Goes to the journal, with the search field ready. [[/]] does the same.',
        },
        {
          name: 'Show all',
          text: 'Opens today with all of its lines. It appears when today has many.',
        },
        {
          name: 'A day of the heatmap',
          mark: 5,
          covers: [],
          text: 'Opens the day with its finished lines. Point at it to see how many there are.',
          fromData: [
            'HeatmapGrid.tsx: `${formatCalendarDay(day)}, ${count ? describeDayCount(count) : getDayState(0, day === today).name}`',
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
          text: 'Shows how many lines you finished in the year, on how many days, and your largest categories. The button is there in December, and in January for the year before.',
        },
        {
          name: 'Open that day',
          text: 'Opens the last day with a finished line, or the fullest day in **Year in review**.',
        },
      ],
    },
    {
      title: 'Your last days',
      entries: [
        {
          name: '7 days, 30 days',
          mark: 6,
          covers: ['Days to show'],
          text: 'How many days the chart shows.',
          choices: ['7 days', '30 days'],
          starts: '7 days',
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
          covers: [],
          text: 'Shows how the number is made up from the categories inside it.',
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
          name: 'Save as image',
          text: 'Saves the day as a picture on your computer.',
          words: 'share picture png',
        },
        {
          name: 'Show the lines in the image',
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
          text: 'Finds finished lines by a word in them. Press **Search** to start.',
        },
        {
          name: 'All, This week, This month',
          covers: ['Filter finished lines by period'],
          text: 'Shows only the finished lines of a period.',
          choices: ['All', 'This week', 'This month'],
          starts: 'All',
        },
        {
          name: 'Other period',
          covers: ['Choose another period, current'],
          also: ['This year', 'Last 30 days', 'Custom range'],
          text: 'More periods. The button then shows the chosen one.',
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
          name: 'Clear',
          also: ['Clear filters'],
          text: 'Shows all finished lines again.',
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
      entries: [
        {
          name: 'New category',
          text: 'Opens an empty form on a phone. On a computer, the form is there already.',
        },
        {
          name: 'Name',
          covers: ['Name', 'Category name'],
          text: 'The name of the category, up to 30 characters.',
        },
        {
          name: 'Color',
          covers: CATEGORY_COLORS.map((color) => `Select ${color} color`),
          text: 'The color of the dot before the name.',
        },
        {
          name: 'The place of the category',
          covers: [],
          text: 'Puts the category inside another one. There are two levels.',
          choices: ['None — main category'],
          isOnlyPrompt: true,
          fromData: ['CategoryCreationForm.tsx: category.name'],
        },
        {
          name: 'Create',
          covers: ['Create', 'Add'],
          text: 'Makes the category.',
        },
        {
          name: '+ beside a category',
          covers: ['Add subcategory to'],
          text: 'Makes a category inside this one.',
        },
        {
          name: 'Edit',
          text: 'Changes the name, the color and the place of a category. General only gets another color.',
        },
        { name: 'Save', text: 'Saves the name, the color and the place.' },
        {
          name: 'Delete',
          text: 'Deletes a category. First you choose where its finished lines go.',
        },
        {
          name: 'Move finished lines to',
          text: 'The category that gets the finished lines.',
          fromData: [
            'CategoryManageDialog.tsx: getCategoryPath(candidate, categories)',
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
          text: 'Light, dark, or the same as your computer. System belongs to the Default palette only.',
          choices: ['Light', 'Dark', 'System'],
          starts: 'System',
        },
        {
          name: 'Palette',
          text: 'The colors of the pages and of the heatmap.',
          choices: Object.values(THEME_FAMILY_LABEL),
          starts: 'Default',
        },
        {
          name: 'Undo',
          text: 'Brings back the theme that you had before your first choice here.',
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
          name: 'Delete account',
          text: 'Deletes the account with the finished lines, categories and skills in it. First you type a word to confirm. What is on your Macs stays there.',
        },
        {
          name: 'The field in that window',
          covers: ['Type'],
          text: 'Type `delete` here, and the button works.',
        },
        {
          name: 'Single-letter keys',
          text: 'Turns the keys [[/]], [[?]], [[J]] and [[K]] on or off in this browser. Turn them off when you dictate to your computer.',
          starts: 'On',
        },
        { name: 'Show all keys', text: 'Opens **Help** at the list of keys.' },
      ],
    },
    {
      title: 'Skill Tree',
      text: 'Skill Tree holds only tasks from the old web to-do list. Lines from CoreLive for Mac are in the journal.',
      entries: [
        {
          name: 'A skill',
          covers: [],
          text: 'Opens its tasks. A skill gets warmer when it has more of them.',
          fromData: ['SkillNodeCircle.tsx: n.name'],
        },
        { name: 'Add skill', text: 'Makes a new skill.' },
        { name: 'Rename', text: 'Changes the name of a skill.' },
        { name: 'Remove', text: 'Removes a skill that has no tasks.' },
        {
          name: 'Unassign',
          text: 'Takes a task out of the skill.',
        },
        {
          name: 'unassigned tasks',
          text: 'Opens the list of tasks without a skill. The button shows how many there are.',
          also: ['unassigned task'],
        },
        {
          name: 'The search field in the list',
          covers: ['Search unassigned tasks'],
          text: 'Finds a task in that list.',
        },
        {
          name: 'Assign to',
          text: 'The skill for the tasks you marked.',
          fromData: ['UnassignedTasksPanel.tsx: name'],
        },
        {
          name: 'A task in the list',
          covers: ['Drag onto a skill'],
          text: 'Mark it, or drag it onto a skill.',
          fromData: ['UnassignedTaskRow.tsx: todoTextById.get(id)'],
        },
        {
          name: 'Assign tasks',
          text: 'Gives the marked tasks that skill.',
          also: ['Assign', 'Assign task'],
        },
        {
          name: '✕ on the list',
          covers: ['Close unassigned tasks'],
          text: 'Closes the list.',
        },
      ],
    },
    {
      title: 'On every page',
      entries: [
        { name: 'Cancel', text: 'Closes a form without a change.' },
        {
          name: 'Retry',
          covers: [
            'Retry activity',
            'Retry all',
            'Retry categories',
            'Retry day details',
            'Retry journal',
            'Retry loading more',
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
          name: 'Write to us on GitHub',
          covers: ['Write to us on GitHub', 'Report it on GitHub'],
          text: 'Opens a new report in the public list of problems.',
        },
      ],
    },
  ],
}
