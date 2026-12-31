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
      title: 'Settings',
      text: 'These belong to your account, so they are the same in every browser.',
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
      ],
    },
    {
      title: 'The menu of your account',
      text: 'It opens from your name at the top left.',
      entries: [
        {
          name: 'Your name',
          mark: 1,
          covers: ['Account'],
          text: 'Opens the menu.',
          fromData: ['AppSidebar.tsx: user?.firstName'],
        },
        {
          name: 'Change theme',
          text: 'The same choices as in Settings, without leaving the page.',
        },
        {
          name: 'Log out',
          text: 'Ends the sign-in in this browser. Nothing is deleted.',
        },
        {
          name: 'Get CoreLive for Mac',
          text: 'Opens the download of CoreLive for Mac.',
        },
      ],
    },
    {
      title: 'The list on the left',
      entries: [
        {
          name: 'The button beside the title',
          mark: 2,
          covers: ['Toggle Sidebar'],
          text: 'Hides the list, or shows it again. [[⌘B]] does the same.',
          words: 'sidebar',
        },
        {
          name: 'Skip to content',
          text: 'Appears when you press [[tab]] once. It jumps past the list.',
        },
        {
          name: 'Dashboard',
          text: 'Opens the page with your year, your last days and the journal.',
        },
        { name: 'Journal', text: 'Jumps to the list of all finished lines.' },
        {
          name: 'Skill Tree',
          text: 'Opens the page with your skills. It holds only tasks from the old web to-do list.',
        },
        { name: 'Settings', text: 'Opens the settings of CoreLive Dashboard.' },
        {
          name: 'A category in the list',
          covers: [],
          text: 'Shows the finished lines of that category, with those of the categories inside it.',
          fromData: ['Category.tsx: category.name'],
        },
        {
          name: '+',
          mark: 3,
          covers: ['Add category'],
          text: 'Opens a small form for a new category.',
        },
        {
          name: 'Manage categories',
          mark: 4,
          text: 'Opens the window with all categories.',
        },
      ],
    },
    {
      title: 'Categories',
      entries: [
        {
          name: 'Name',
          covers: ['Name', 'Category name', 'Rename category'],
          text: 'The name of the category, up to 30 characters.',
        },
        {
          name: 'Parent category',
          text: 'Puts the category inside another one. There are two levels.',
          choices: ['None — main category'],
          isOnlyPrompt: true,
          fromData: ['CategoryManageDialog.tsx: category.name'],
        },
        {
          name: 'Category color',
          covers: [
            'Category color',
            ...CATEGORY_COLORS.map((color) => `Select ${color} color`),
          ],
          text: 'The color of the dot before the name.',
          choices: CATEGORY_COLORS,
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
          name: 'The pencil',
          covers: ['Rename'],
          text: 'Changes the name, the color and the place of a category. General only gets another color.',
          also: ['Recolor'],
        },
        {
          name: 'Save changes',
          covers: ['Save changes', 'Save'],
          text: 'Saves the name and the color.',
        },
        {
          name: 'The bin',
          covers: ['Delete'],
          text: 'Deletes a category. First you choose where its finished lines go.',
        },
        {
          name: 'Move entries to',
          text: 'The category that gets the finished lines.',
          fromData: [
            'CategoryManageDialog.tsx: getCategoryPath(candidate, categories)',
          ],
        },
      ],
    },
    {
      title: 'Your year and your last days',
      entries: [
        {
          name: 'Year in review',
          mark: 5,
          text: 'Shows how many lines you finished this year, on how many days, and your largest categories. The button is there in December.',
        },
        {
          name: 'A day of the heatmap',
          mark: 6,
          covers: [],
          text: 'Opens the day with its finished lines. Point at it to see how many there are.',
          fromData: ['ContributionGraph.tsx: formatCalendarDay(dateKey)'],
        },
        {
          name: '7 days, 30 days',
          mark: 7,
          covers: ['Activity period'],
          text: 'How many days the chart below your year shows.',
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
        { name: 'View day', text: 'Opens the chosen day.' },
        {
          name: 'A category with its number',
          covers: [],
          text: 'Shows how the number is made up from the categories inside it.',
          fromData: ['CategoryTotalChip.tsx: category.name'],
        },
        {
          name: 'The picture button',
          covers: ['Save as image'],
          text: 'Saves the open day as a picture.',
        },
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
          name: '✕ on the Sunday recap',
          covers: ['Dismiss the Sunday recap until next week'],
          text: 'Closes the short summary that appears on Sundays.',
        },
      ],
    },
    {
      title: 'Completion journal',
      entries: [
        {
          name: 'The search field',
          covers: ['Search completed tasks'],
          text: 'Finds finished lines by a word in them.',
        },
        { name: 'Search', text: 'Starts the search.' },
        {
          name: 'All, This week, This month',
          covers: ['Filter wins by completion period'],
          text: 'Shows only the finished lines of a period.',
          choices: ['All', 'This week', 'This month'],
          starts: 'All',
        },
        {
          name: 'More',
          covers: ['Choose another completion period, current'],
          text: 'More periods. The button then shows the chosen one.',
          also: ['This year', 'Last 30 days', 'Custom range'],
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
          words: 'previous next month custom range',
        },
        { name: 'Apply range', text: 'Uses the two days you chose.' },
        {
          name: 'All categories',
          covers: ['Filter wins by category'],
          text: 'Shows only the finished lines of a category.',
          choices: ['All categories'],
          isOnlyPrompt: true,
          starts: 'All categories',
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
          text: 'Shows all finished lines again.',
          also: ['Clear filters'],
        },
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
        {
          name: 'Cancel',
          covers: ['Cancel', 'Cancel editing'],
          text: 'Closes a form without a change.',
        },
        { name: 'Close', text: 'Closes a window.' },
        {
          name: 'Retry',
          covers: [
            'Retry',
            'Retry activity',
            'Retry day details',
            'Retry journal',
            'Retry loading more',
          ],
          text: 'Loads again what could not be loaded.',
        },
        {
          name: 'Try again',
          text: 'Appears when a page could not be shown. It draws the page again.',
        },
        {
          name: 'Start page',
          text: 'Leaves a page that could not be shown.',
        },
      ],
    },
  ],
}
