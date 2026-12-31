import type { AppPlaceAPI } from '@corelive/desktop-contract/app-place'

import { subscribeToMain } from '../ipc/subscribeToMain'
import { typedInvoke } from '../ipc/typedInvoke'

/** Lets a window read where the app runs and ask for the move to the Applications folder.
 * The preloads of LiveEditor and Settings share it.
 * @example const place = createAppPlaceBridge()
 */
export function createAppPlaceBridge(): AppPlaceAPI {
  return {
    read: async () => typedInvoke('app-place'),
    move: async (): Promise<void> => typedInvoke('app-move'),
    onChanged: (listener) => subscribeToMain('app-place-changed', listener),
  }
}
