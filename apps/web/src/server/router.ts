import { deleteAccount, wasDeleted, whoami } from './procedures/account'
import {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
} from './procedures/category'
import { restoreCategory } from './procedures/categoryRestore'
import {
  syncCategoryApply,
  syncCategoryReceipts,
} from './procedures/categorySync'
import { getDayDetail, getHeatmap, getJournal } from './procedures/completed'
import { historyRange } from './procedures/completionHistory'
import {
  syncApply,
  syncBootstrap,
  syncCheckpoint,
  syncReceipts,
} from './procedures/completionSync'
import {
  getDashboardAppearance,
  setDashboardAppearance,
} from './procedures/dashboardAppearance'
import { bootstrapHome } from './procedures/home'
import {
  addSkill,
  assignTask,
  getMyTree,
  getUnassignedPool,
  getUnassignedPoolPage,
  removeSkill,
  renameSkill,
  restoreSkill,
  startFromCategories,
  clearStartedSkills,
  unassignTask,
} from './procedures/skillTree'
import {
  listUnsortedLines,
  moveAssignments,
  sortByCategory,
  sortLines,
  takeOut,
} from './procedures/skillTreeLines'

export const router = {
  account: {
    whoami,
    delete: deleteAccount,
    wasDeleted,
  },
  dashboardAppearance: {
    get: getDashboardAppearance,
    set: setDashboardAppearance,
  },
  home: {
    bootstrap: bootstrapHome,
  },
  category: {
    list: listCategories,
    create: createCategory,
    update: updateCategory,
    delete: deleteCategory,
    restore: restoreCategory,
    syncApply: syncCategoryApply,
    syncReceipts: syncCategoryReceipts,
  },
  completed: {
    syncApply,
    syncReceipts,
    syncCheckpoint,
    syncBootstrap,
    heatmap: getHeatmap,
    dayDetail: getDayDetail,
    historyRange,
    journal: getJournal,
  },
  skillTree: {
    getMyTree,
    getUnassignedPool,
    getUnassignedPoolPage,
    assignTask,
    unassignTask,
    addSkill,
    renameSkill,
    removeSkill,
    restoreSkill,
    startFromCategories,
    clearStartedSkills,
    listUnsortedLines,
    sortLines,
    sortByCategory,
    takeOut,
    moveAssignments,
  },
}

export type AppRouter = typeof router
