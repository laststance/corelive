/**
 * Reads the menus and the agent tools of the Mac app by running their real code.
 *
 * `check-help.ts` compares the result with the help on the website. `electron` is replaced by a
 * stand-in, so nothing opens and it also works on Linux, where CI runs.
 *
 * @module readMenus
 */
import { readdirSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'

import ts from '@typescript/typescript6'
import type { MenuItemConstructorOptions } from 'electron'

/** The global that carries built menus out of the stand-in. */
const BUILT_MENUS = '__coreliveHelpMenus'

const ELECTRON_STAND_IN = `data:text/javascript,${encodeURIComponent(`
globalThis.${BUILT_MENUS} = []
export const app = { getName: () => 'CoreLive', getVersion: () => '0.0.0', isPackaged: true }
export const Menu = {
  buildFromTemplate: (template) => (globalThis.${BUILT_MENUS}.push(template), template),
  setApplicationMenu: () => {},
}
export const BrowserWindow = {}, dialog = {}, nativeImage = {}, Notification = {}, shell = {}, Tray = {}
`)}`

/** The two files that may build a menu. The check fails when a third one does. */
const MENU_FILES = ['MenuManager.ts', 'SystemTrayManager.ts']

/** One item of a menu, as a person sees it. */
export interface MenuItem {
  /** Title of the menu, for example `File`. */
  menu: string
  name: string
  /** Electron's spelling of the key, or an empty text. */
  accelerator: string
}

/** Lists the items of one menu without its lines.
 * @example itemsOf('File', template) // => [{ menu: 'File', name: 'New Task', accelerator: '' }, …]
 */
function itemsOf(
  menu: string,
  template: MenuItemConstructorOptions[],
): MenuItem[] {
  return template.flatMap(({ label, role, type, accelerator, submenu }) => {
    if (type === 'separator') return []
    // macOS shows a name of its own for a role, and only a label tells which one.
    const name = label ?? `the item with the role ${role}, which has no label`
    return [
      { menu, name, accelerator: String(accelerator ?? '') },
      // A menu inside a menu has items of its own.
      ...(Array.isArray(submenu) && submenu.length > 0
        ? itemsOf(`${menu} > ${name}`, submenu)
        : []),
    ]
  })
}

/**
 * Reads every label from the source of the two menu files.
 *
 * {@link readMenus} builds the menus in one state. This also finds an item that only another state has.
 * @param electronDirectory - The folder with the code of the main process.
 * @example readMenuLabels('/repo/apps/desktop/electron') // => ['New Task', 'Open File…', …]
 */
export function readMenuLabels(electronDirectory: string): string[] {
  const labels: string[] = []
  const textsIn = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) labels.push(node.text)
    ts.forEachChild(node, textsIn)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'label')
      textsIn(node.initializer)
    else ts.forEachChild(node, visit)
  }
  for (const file of MENU_FILES)
    visit(
      ts.createSourceFile(
        file,
        readFileSync(join(electronDirectory, file), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      ),
    )
  return [...new Set(labels)]
}

/**
 * Finds files that build a menu which {@link readMenus} does not read.
 * @param electronDirectory - The folder with the code of the main process.
 * @returns File names relative to that folder; empty when there are none.
 * @example findUnreadMenus('/repo/apps/desktop/electron') // => []
 */
export function findUnreadMenus(electronDirectory: string): string[] {
  return readdirSync(electronDirectory, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .filter((file) => !MENU_FILES.includes(file))
    .filter((file) =>
      /\bbuildFromTemplate\b|\bnew (Menu|MenuItem)\(/.test(
        readFileSync(join(electronDirectory, file), 'utf8'),
      ),
    )
}

/**
 * Builds the menu bar and the menu of the menu bar icon, and lists the agent tools.
 *
 * It changes `process.platform`, because the app menu exists only on a Mac. Call it once per process.
 * @returns The items of both menus, for each tool whether it only reads, and the first keys.
 * @throws When the code of a menu throws.
 * @example const { menuBar, menuBarIcon, tools } = await readMenus()
 */
export async function readMenus(): Promise<{
  menuBar: MenuItem[]
  menuBarIcon: MenuItem[]
  tools: Map<string, { readOnly: boolean }>
  /** The keys of a new Mac, in Electron's spelling. */
  firstKeys: { toggleLiveEditor: string; newTask: string }
}> {
  registerHooks({
    resolve: (specifier, context, next) =>
      specifier === 'electron'
        ? { url: ELECTRON_STAND_IN, format: 'module', shortCircuit: true }
        : next(specifier, context),
  })
  Object.defineProperty(process, 'platform', { value: 'darwin' })

  const { MenuManager } = await import('../../electron/MenuManager')
  const { SystemTrayManager } = await import('../../electron/SystemTrayManager')
  const { coreLiveTools } = await import('../../electron/mcp/tools')
  const { ConfigManager } = await import('../../electron/ConfigManager')

  const menuBar = new MenuManager()
    .buildMenuTemplate()
    .flatMap((menu) =>
      menu.label !== undefined && Array.isArray(menu.submenu)
        ? itemsOf(menu.label, menu.submenu)
        : itemsOf('Menu bar', [menu]),
    )

  const iconMenu = new SystemTrayManager({} as never)
  Object.assign(iconMenu, {
    tray: { isDestroyed: () => false, setContextMenu: () => {} },
  })
  iconMenu.updateTrayMenu()
  iconMenu.createFallbackMenu()
  const built = Reflect.get(
    globalThis,
    BUILT_MENUS,
  ) as MenuItemConstructorOptions[][]

  // Only this method runs: a whole ConfigManager would write a file on this computer.
  const { shortcuts } = ConfigManager.prototype.getDefaultConfig()

  return {
    firstKeys: {
      toggleLiveEditor: shortcuts.toggleLiveEditor,
      newTask: shortcuts.newTask,
    },
    menuBar,
    menuBarIcon: built.flatMap((template) =>
      itemsOf('Menu bar icon', template),
    ),
    tools: new Map(
      Object.entries(coreLiveTools).map(([name, { readOnly }]) => [
        name,
        { readOnly },
      ]),
    ),
  }
}
