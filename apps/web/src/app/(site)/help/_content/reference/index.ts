import type { ReferencePage } from '../types'

import { DASHBOARD } from './dashboard'
import { LIVE_EDITOR } from './liveEditor'
import { MAC_SETTINGS } from './macSettings'
import { MENUS } from './menus'

/** The reference pages that list names of screens, in the order of the start page. */
export const REFERENCE_PAGES: readonly ReferencePage[] = [
  MAC_SETTINGS,
  LIVE_EDITOR,
  MENUS,
  DASHBOARD,
]
