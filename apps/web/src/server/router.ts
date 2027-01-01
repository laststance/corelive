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
import { refuseSkillTree } from './procedures/refuseSkillTree'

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
  /** What older versions of CoreLive for Mac still ask for. */
  skillTree: {
    getMyTree: refuseSkillTree,
    getUnassignedPoolPage: refuseSkillTree,
    assignTask: refuseSkillTree,
    unassignTask: refuseSkillTree,
  },
}

export type AppRouter = typeof router
