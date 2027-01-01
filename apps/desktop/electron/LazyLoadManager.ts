import type * as AutoUpdaterModule from './AutoUpdater'
import type * as MenuManagerModule from './MenuManager'
import type * as NotificationManagerModule from './NotificationManager'
import type * as ShortcutManagerModule from './ShortcutManager'
import type * as SystemIntegrationErrorHandlerModule from './SystemIntegrationErrorHandler'
import type * as SystemTrayManagerModule from './SystemTrayManager'

// These paths match the separate CommonJS entries emitted by electron-vite.
const componentFactories = {
  SystemTrayManager: () => {
    const module: typeof SystemTrayManagerModule = require('./SystemTrayManager.cjs')
    return module.SystemTrayManager
  },
  NotificationManager: () => {
    const module: typeof NotificationManagerModule = require('./NotificationManager.cjs')
    return module.NotificationManager
  },
  ShortcutManager: () => {
    const module: typeof ShortcutManagerModule = require('./ShortcutManager.cjs')
    return module.ShortcutManager
  },
  AutoUpdater: () => {
    const module: typeof AutoUpdaterModule = require('./AutoUpdater.cjs')
    return module.AutoUpdater
  },
  MenuManager: () => {
    const module: typeof MenuManagerModule = require('./MenuManager.cjs')
    return module.MenuManager
  },
  SystemIntegrationErrorHandler: () => {
    const module: typeof SystemIntegrationErrorHandlerModule = require('./SystemIntegrationErrorHandler.cjs')
    return module.SystemIntegrationErrorHandler
  },
}

type ComponentName = keyof typeof componentFactories
type ComponentConstructor<Name extends ComponentName> = ReturnType<
  (typeof componentFactories)[Name]
>

export const lazyLoadManager = {
  /**
   * Loads a manager when the main process initializes native integrations. Node keeps the module until the process
   * ends, so a second call gives the same constructor. It forgets a module that failed, so a later call tries again.
   * @param componentName - Manager to load from the compiled Electron bundle.
   * @returns The manager constructor associated with the requested name.
   * @example await lazyLoadManager.loadComponent('MenuManager')
   */
  async loadComponent<Name extends ComponentName>(
    componentName: Name,
  ): Promise<ComponentConstructor<Name>> {
    // The table cannot express that each name has the constructor of its own module.
    return componentFactories[componentName]() as ComponentConstructor<Name>
  },
}
