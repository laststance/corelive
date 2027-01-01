import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, onTestFinished, test } from 'vitest'

import type { ReferencePage } from '../../web/src/app/(site)/help/_content/types'

import {
  checkArticles,
  checkPictures,
  checkWords,
  compareMenus,
  compareTools,
  compareWindow,
  macKeys,
} from './help/compareHelp'
import { readKeys } from './help/readKeys'
import { findUnreadMenus } from './help/readMenus'
import { WindowReader, type Control } from './help/readWindow'

const repository = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../..',
)

/** Copies the app with the script, so that a test can change it. The installed packages are shared. */
function copyRepository(): string {
  const copy = mkdtempSync(join(tmpdir(), 'corelive-help-'))
  onTestFinished(() => rmSync(copy, { recursive: true, force: true }))
  for (const path of [
    'apps/desktop/chrome-extension',
    'apps/desktop/electron',
    'apps/desktop/package.json',
    'apps/desktop/renderer',
    'apps/desktop/scripts',
    'apps/web/package.json',
    'apps/web/src',
    'packages/desktop-contract',
    'packages/live-editor',
  ])
    cpSync(join(repository, path), join(copy, path), {
      recursive: true,
      filter: (source) => !/node_modules/.test(source),
    })
  for (const folder of ['', 'apps/desktop', 'apps/web', 'packages/live-editor'])
    symlinkSync(
      join(repository, folder, 'node_modules'),
      join(copy, folder, 'node_modules'),
    )
  return copy
}

/** Changes one place of a file, and fails when the place is not there. */
function change(root: string, file: string, from: string, to: string): void {
  const path = join(root, file)
  const source = readFileSync(path, 'utf8')
  expect(source).toContain(from)
  writeFileSync(path, source.replace(from, to))
}

/** Runs the command that CI runs. */
function runCheck(root: string): {
  status: number | null
  stdout: string
  stderr: string
} {
  return spawnSync(
    process.execPath,
    [
      join(repository, 'node_modules/tsx/dist/cli.mjs'),
      'scripts/check-help.ts',
    ],
    { cwd: join(root, 'apps/desktop'), encoding: 'utf8' },
  )
}

/** Reads the controls of a window that is made of one file. */
async function readControls(source: string): Promise<Control[]> {
  const folder = mkdtempSync(join(tmpdir(), 'corelive-window-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  writeFileSync(join(folder, 'Window.tsx'), source)
  return (await new WindowReader(folder).read(['Window.tsx'])).controls
}

const namesIn = (controls: Control[]): string[][] =>
  controls.map(({ names }) => names)

// Value: protects=a help without a gap; fails_when=the app and the help differ in any name, key, message or link;
// no_claim=that the explanations are right, which only a person who uses the app can tell.
test('the help has every setting, menu item, button and agent tool, and nothing that is gone', () => {
  // Act
  const { status, stdout, stderr } = runCheck(repository)

  // Assert
  expect(stderr).toBe('')
  expect(stdout).toContain('The help is complete: 0 missing, 0 out of date.')
  expect(status).toBe(0)
}, 60_000)

const SETTINGS = 'apps/desktop/renderer/settings/ElectronSettingsPage.tsx'

// Value: protects=a new, renamed or removed part of the app cannot be forgotten in the help; fails_when=the command
// stays green after a change in the source, or does not name it; no_claim=controls that the code draws without JSX.
test.each([
  {
    title: 'a new setting',
    file: SETTINGS,
    from: 'label="Start at login"',
    to: 'label="Start at login" /><NativeSwitchRow id="scratch" label="Scratch setting"',
    problems: ['mac-settings: the help does not have “Scratch setting”.'],
  },
  {
    title: 'a renamed setting',
    file: SETTINGS,
    from: 'label="Keep on top"',
    to: 'label="Stay on top"',
    problems: [
      'mac-settings: the help does not have “Stay on top”.',
      'mac-settings: “Keep on top” does not exist any more.',
    ],
  },
  {
    title: 'a new item in the menu bar',
    file: 'apps/desktop/electron/MenuManager.ts',
    from: "label: 'New Line',",
    to: "label: 'Print…', accelerator: 'CmdOrCtrl+P' }, {\n          label: 'New Line',",
    problems: ['menus: the help does not have File > Print….'],
  },
  {
    title: 'a menu item with another key',
    file: 'apps/desktop/electron/MenuManager.ts',
    from: "accelerator: 'CmdOrCtrl+O',",
    to: "accelerator: 'Shift+CmdOrCtrl+O',",
    problems: ['menus: File > Open File… has ⇧⌘O, and the help says ⌘O.'],
  },
  {
    title: 'another first shortcut for LiveEditor',
    file: 'apps/desktop/electron/ConfigManager.ts',
    from: "toggleLiveEditor: 'Alt+Space',",
    to: "toggleLiveEditor: 'Control+Space',",
    problems: ['keys: toggleLiveEditor has ⌃Space, and the help says ⌥ Space.'],
  },
  {
    title: 'a new item in the menu of the menu bar icon',
    file: 'apps/desktop/electron/SystemTrayManager.ts',
    from: "label: 'Settings',",
    to: "label: 'Pause' }, {\n          label: 'Settings',",
    problems: ['menus: the help does not have Menu bar icon > Pause.'],
  },
  {
    title: 'a new button in Details',
    file: 'apps/desktop/renderer/NativeDetails.tsx',
    from: 'Write a line\n          </Button>',
    to: 'Write a line\n          </Button>\n          <Button>Print writing</Button>',
    problems: ['live-editor: the help does not have “Print writing”.'],
  },
  {
    title: 'a new item in the account menu of the Dashboard',
    file: 'apps/web/src/components/AppSidebar.tsx',
    from: '<LogoutButton />',
    to: '<LogoutButton /><DropdownMenuItem>Invite a friend</DropdownMenuItem>',
    problems: ['dashboard: the help does not have “Invite a friend”.'],
  },
  {
    title: 'a menu item that only one state shows',
    file: 'apps/desktop/electron/SystemTrayManager.ts',
    from: "        {\n          label: 'Settings',",
    to: "        ...(this.isQuitting ? [{ label: 'Quitting' }] : []),\n        {\n          label: 'Settings',",
    problems: [
      'menus: the help does not have “Quitting”, which stands in the source of a menu.',
    ],
  },
  {
    title: 'a menu item that only has a role',
    file: 'apps/desktop/electron/MenuManager.ts',
    from: "{ label: 'Paste', accelerator",
    to: "{ role: 'pasteAndMatchStyle' },\n        { label: 'Paste', accelerator",
    problems: [
      'menus: the help does not have Edit > the item with the role pasteAndMatchStyle, which has no label.',
    ],
  },
  {
    title: 'another button in a question of macOS',
    file: 'apps/desktop/electron/offline/NoteFiles.ts',
    from: "buttons: ['Load the File', 'Keep My Text']",
    to: "buttons: ['Load the File', 'Compare', 'Keep My Text']",
    problems: ['No text of the help says “Compare”'],
  },
  {
    title: 'another button of the Chrome extension',
    file: 'apps/desktop/chrome-extension/popup.html',
    from: '<button id="submit"',
    to: '<button>Add as note</button><button id="submit"',
    problems: ['No text of the help says “Add as note”'],
  },
  {
    title:
      'more words in a button of the Chrome extension, in a tag of their own',
    file: 'apps/desktop/chrome-extension/popup.html',
    from: '        Add to finished\n      </button>',
    to: '        Add to finished <strong>and share</strong>\n      </button>',
    problems: ['No text of the help says “Add to finished and share”'],
  },
  {
    title: 'another key in the Dashboard',
    file: 'apps/web/src/hooks/useKeyboardNav.ts',
    from: "event.key === 'j' || event.key === 'ArrowRight'",
    to: "event.key === 'x' || event.key === 'ArrowRight'",
    problems: [
      'keys: the help does not have X, which a window listens for.',
      'keys: no window listens for J any more.',
    ],
  },
  {
    title: 'a new key with a sign',
    file: 'apps/web/src/hooks/useKeyboardNav.ts',
    from: "event.key === 'j' || event.key === 'ArrowRight'",
    to: "event.key === ';' || event.key === 'j' || event.key === 'ArrowRight'",
    problems: ['keys: the help does not have ;, which a window listens for.'],
  },
  {
    title: 'a key in a list',
    file: 'apps/web/src/hooks/useKeyboardNav.ts',
    from: "event.key === 'j' || event.key === 'ArrowRight'",
    to: "['j', 'x', 'ArrowRight'].includes(event.key)",
    problems: ['keys: the help does not have X, which a window listens for.'],
  },
  {
    title: 'arrow keys that only one of two windows has',
    file: 'apps/web/src/app/(account)/(main)/home/_components/ContributionGraph.tsx',
    from: '  ArrowUp: -1,',
    to: '',
    problems: ['keys: no window listens for ↑ any more.'],
  },
  {
    title: 'a button with an apostrophe in a question of macOS',
    file: 'apps/desktop/electron/offline/NoteFiles.ts',
    from: "buttons: ['Load the File', 'Keep My Text']",
    to: "buttons: ['Load the File', \"Don't Load\", 'Keep My Text']",
    problems: ["No text of the help says “Don't Load”"],
  },
  {
    title: 'another key for Your year, which articles name',
    file: 'apps/desktop/electron/MenuManager.ts',
    from: "accelerator: 'CmdOrCtrl+Y',",
    to: "accelerator: 'CmdOrCtrl+J',",
    problems: ['menus: View > Your Year has ⌘J, and the help says ⌘Y.'],
  },
  {
    title: 'a control that no window seems to draw',
    file: 'apps/desktop/renderer/settings/TodayEmberSetting.tsx',
    from: 'export function TodayEmberSetting',
    to: 'export const forgotten = { row: () => <button>Lost</button> }\n\nexport function TodayEmberSetting',
    problems: ['This control belongs to no window that this script reads.'],
  },
  {
    title: 'a new agent tool',
    file: 'apps/desktop/electron/mcp/tools.ts',
    from: '  append_unfinished_task: tool(',
    to: "  print_note: tool('Print a note.', false, empty),\n  append_unfinished_task: tool(",
    problems: ['agent-tools: the help does not have the tool print_note.'],
  },
  {
    title: 'a renamed agent tool',
    file: 'apps/desktop/electron/mcp/tools.ts',
    from: '  open_about: tool(',
    to: '  open_version: tool(',
    problems: [
      'agent-tools: the help does not have the tool open_version.',
      'agent-tools: open_about does not exist any more.',
    ],
  },
])(
  '$title without help fails the command and is named',
  ({ file, from, to, problems }) => {
    // Arrange
    const copy = copyRepository()
    change(copy, file, from, to)

    // Act
    const { status, stderr } = runCheck(copy)

    // Assert
    for (const problem of problems) expect(stderr).toContain(`✗ ${problem}`)
    expect(status).toBe(1)
  },
  60_000,
)

// Value: protects=a window that nobody listed; fails_when=a third window of the Mac app stays unread;
// no_claim=windows that open a web address.
test('a new window of the Mac app without a help page fails the command', () => {
  // Arrange
  const copy = copyRepository()
  const renderer = join(copy, 'apps/desktop/renderer')
  writeFileSync(
    join(renderer, 'timer.html'),
    '<script type="module" src="/timer.tsx"></script>',
  )
  writeFileSync(
    join(renderer, 'timer.tsx'),
    'export const Timer = () => <button>Start</button>',
  )

  // Act
  const { status, stderr } = runCheck(copy)

  // Assert
  expect(stderr).toContain(
    '✗ timer.html has controls, and no page of the help lists them.  (apps/desktop/renderer/timer.tsx:1)',
  )
  expect(status).toBe(1)
}, 60_000)

// Value: protects=the questions that CoreLive asks in a window of macOS; fails_when=a comment with the old name of a
// button hides that the button has another name now; no_claim=the text of the question.
test('a renamed button in a question of macOS fails the command, also when comments have the old name', () => {
  // Arrange
  const copy = copyRepository()
  const folder = join(copy, 'apps/desktop/electron/applicationsFolder.ts')
  const source = readFileSync(folder, 'utf8')
  expect(source).toContain("buttons: ['Move to Applications', 'Not Now']")
  writeFileSync(
    folder,
    source.replace(
      /^(\s+buttons: \[.*)'Not Now'/gm,
      "// buttons: ['Not Now']\n$1'Remind me'",
    ),
  )

  // Act
  const { status, stderr } = runCheck(copy)

  // Assert
  expect(stderr).toContain(
    '✗ updates: **Not Now** is on no screen of CoreLive.',
  )
  expect(stderr).toContain('✗ No text of the help says “Remind me”')
  expect(status).toBe(1)
}, 60_000)

// Value: protects=menus that another file builds; fails_when=such a file goes unnoticed; no_claim=menus from a package.
test('a menu in a file that the script does not read is found', () => {
  // Arrange
  const folder = mkdtempSync(join(tmpdir(), 'corelive-menus-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  writeFileSync(join(folder, 'DockMenu.ts'), 'Menu.buildFromTemplate([])')
  writeFileSync(join(folder, 'MenuManager.ts'), 'Menu.buildFromTemplate([])')

  // Act / Assert
  expect(findUnreadMenus(folder)).toEqual(['DockMenu.ts'])
})

test('help for a menu item that is gone fails the check', () => {
  // Arrange
  const page: ReferencePage = {
    slug: 'menus',
    title: 'Menus',
    text: '',
    unit: ['menu item', 'menu items'],
    groups: [
      {
        title: 'File',
        entries: [
          { name: 'New Task', text: '' },
          { name: 'Print…', text: '' },
        ],
      },
    ],
  }

  // Act
  const problems = compareMenus(page, [
    { menu: 'File', name: 'New Task', accelerator: '' },
  ])

  // Assert
  expect(problems).toEqual([
    { text: 'menus: File > Print… does not exist any more.' },
  ])
})

// Value: protects=people who let an agent read only; fails_when=a tool that changes something is still called
// harmless, or a tool stands there twice; no_claim=what the tool really does.
test('help that calls a tool harmless when it changes something fails the check', () => {
  // Arrange
  const readNote = {
    name: 'read_draft',
    title: 'Read a note',
    text: '',
    ask: '',
    onlyReads: true,
  } as const

  // Act
  const problems = compareTools(
    [{ title: 'Notes', tools: [readNote, readNote] }],
    new Map([['read_draft', { readOnly: false }]]),
  )

  // Assert
  expect(problems.map(({ text }) => text)).toEqual([
    'agent-tools: read_draft is there twice.',
    'agent-tools: read_draft can change something, and the help says that it only reads.',
    'agent-tools: read_draft can change something, and the help says that it only reads.',
  ])
})

// Value: protects=buttons whose name ends with three dots; fails_when=such a button counts as one that is only at work;
// no_claim=nothing beyond protects.
test('a button at work needs no entry, and a button that asks for more does', () => {
  // Arrange
  const page: ReferencePage = {
    slug: 'window',
    title: 'Window',
    text: '',
    unit: ['button', 'buttons'],
    groups: [{ title: 'All', entries: [{ name: 'Save', text: '' }] }],
  }

  // Act
  const problems = compareWindow(page, [
    {
      kind: 'action',
      names: ['Save', 'Saving…', 'Save as…'],
      unread: null,
      at: 'Window.tsx:1',
    },
  ])

  // Assert
  expect(problems.map(({ text }) => text)).toEqual([
    'window: the help does not have “Save as…”.',
  ])
})

test.each([
  ['Shift+CmdOrCtrl+S', '⇧⌘S'],
  ['Ctrl+Command+F', '⌃⌘F'],
  ['CmdOrCtrl+Plus', '⌘+'],
  ['CmdOrCtrl+-', '⌘-'],
  ['', ''],
])('the key %s is written as a Mac shows it', (accelerator, keys) => {
  // Act / Assert
  expect(macKeys(accelerator)).toBe(keys)
})

// Value: protects=the name that a person sees; fails_when=a way to name a control is read wrong; no_claim=ways that
// CoreLive does not use yet, which come back as unread.
test.each([
  {
    title: 'text of a button, without its picture',
    source: '<button><svg aria-hidden="true">x</svg> Save</button>',
    names: ['Save'],
  },
  {
    title: 'both texts of a condition',
    source: "<button>{isNew ? 'Create' : 'Save'}</button>",
    names: ['Create', 'Save'],
  },
  {
    title: 'a label that is linked by its id',
    source:
      '<label htmlFor="size">Font size</label><input id="size" aria-label="Editor font size" />',
    names: ['Font size'],
  },
  {
    title: 'a label around the control, without the explanation in it',
    source:
      '<label><input type="checkbox" /><span>For notes<span>Nothing is finished.</span></span></label>',
    names: ['For notes'],
  },
  {
    title: 'the title of the setting around the control',
    source:
      '<div><h3 className="settings-label">Daily lines</h3><textarea /></div>',
    names: ['Daily lines'],
  },
  {
    title: 'the name for screen readers of a button that only has a picture',
    source: '<button aria-label="Close LiveEditor">✕</button>',
    names: ['Close LiveEditor'],
  },
])('reads $title', async ({ source, names }) => {
  // Act
  const controls = await readControls(
    `export function Window({ isNew }) { return <>${source}</> }`,
  )

  // Assert
  expect(namesIn(controls)).toEqual([names])
})

test('reads a name that another component gives, from every place that uses it', async () => {
  // Act
  const controls = await readControls(`
    const LAST = 'Last'
    function Row({ label }) { return <label>{label}<input type="checkbox" /></label> }
    export function Window() { return <><Row label="First" /><Row label={LAST} /></> }
  `)

  // Assert
  expect(namesIn(controls)).toEqual([['First', 'Last']])
})

// Value: protects=controls that the code draws in a roundabout way; fails_when=one of these forms hides a button;
// no_claim=forms that nobody listed here. A control that no window reaches fails the command anyway.
test.each([
  {
    title: 'a function that makes tags',
    source:
      'const row = () => <button>Hidden</button>\nexport function Window() { return <>{row()}</> }',
  },
  {
    title: 'a constant with tags',
    source:
      'const row = <button>Hidden</button>\nexport function Window() { return <>{row}</> }',
  },
  {
    title: 'a component inside memo',
    source:
      'function Inner() { return <button>Hidden</button> }\nconst Row = memo(Inner)\nexport function Window() { return <Row /> }',
  },
  {
    title: 'a class',
    source:
      'class Row extends Component { render() { return <button>Hidden</button> } }\nexport function Window() { return <Row /> }',
  },
  {
    title: 'another name for a component',
    source:
      'function Inner({ label }) { return <button>{label}</button> }\nconst Row = Inner\nexport function Window() { return <Row label="Hidden" /> }',
  },
  {
    title: 'a list of properties',
    source:
      "function Row({ label }) { return <button>{label}</button> }\nconst ROW = { label: 'Hidden' }\nexport function Window() { return <Row {...ROW} /> }",
  },
  {
    title: 'a value that a property has when nobody gives one',
    source:
      "function Row({ label = 'Hidden' }) { return <button>{label}</button> }\nexport function Window() { return <Row /> }",
  },
  {
    title: 'an element with the role of a button',
    source:
      'export function Window() { return <div role="button" onPointerDown={() => {}}>Hidden</div> }',
  },
  {
    title: 'an element that reacts to a click',
    source:
      'export function Window() { return <li onClick={() => {}}>Hidden</li> }',
  },
  {
    title: 'texts that are put together',
    source:
      "export function Window() { return <button>{'Hid' + 'den'}</button> }",
  },
  {
    title: 'a name only for screen readers',
    source:
      'export function Window() { return <button><i /><span className="sr-only">Hidden</span></button> }',
  },
])('finds a button in $title', async ({ source }) => {
  // Act
  const controls = await readControls(source)

  // Assert
  expect(namesIn(controls)).toEqual([['Hidden']])
})

test.each([
  {
    title: 'a list whose items also hold pictures',
    source:
      "const ITEMS = [{ label: 'Save', icon: <i /> }]\nexport function Window() { return <button>{ITEMS.map((item) => item.label)}</button> }",
    names: ['Save'],
  },
  {
    title: 'a value that stays when a copied object does not have it',
    source:
      "export function Window({ isNew }) { const base = isNew ? {} : { label: 'Connect' }; const props = { label: 'Install', ...base }; return <button>{props.label}</button> }",
    names: ['Install', 'Connect'],
  },
  {
    title: 'every item of a list that is copied into new objects',
    source:
      "const ITEMS = [{ label: 'Save' }, { label: 'Erase all' }]\nexport function Window() { return <>{ITEMS.map((item) => ({ ...item })).map((item) => <button key={item.label}>{item.label}</button>)}</> }",
    names: ['Save', 'Erase all'],
  },
  {
    title: 'texts of a list that stand in one button',
    source:
      "export function Window() { return <button>{['Save', ' changes'].map((word) => word)}</button> }",
    names: ['Save changes'],
  },
  {
    title: 'a control that is only hidden sometimes',
    source:
      "export function Window({ isOff }) { return <button aria-hidden={isOff ? 'true' : 'false'}>Save</button> }",
    names: ['Save'],
  },
  {
    title: 'a text that is not hidden',
    source:
      'export function Window() { return <button><b aria-hidden={false}>Save</b></button> }',
    names: ['Save'],
  },
])('reads $title', async ({ source, names }) => {
  // Act
  const controls = await readControls(source)

  // Assert
  expect(namesIn(controls)).toEqual([names])
})

test('a field that nobody can see or reach is no control', async () => {
  // Act
  const controls = await readControls(
    'export function Window() { return <input type="date" aria-hidden="true" tabIndex={-1} /> }',
  )

  // Assert
  expect(controls).toEqual([])
})

test('a hidden field stays no control when a constant says that it is hidden', async () => {
  // Act
  const controls = await readControls(
    "const hidden = { 'aria-hidden': 'true' }\nexport function Window() { return <input {...hidden} /> }",
  )

  // Assert
  expect(controls).toEqual([])
})

// Value: protects=the page of all keys; fails_when=a comparison is read as another key; no_claim=keys that a package
// handles.
test('reads the keys of a window, with or without ⌘', () => {
  // Arrange
  const folder = mkdtempSync(join(tmpdir(), 'corelive-keys-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  for (const each of [
    'apps/desktop/renderer',
    'apps/web/src/app/(account)/(main)',
    'apps/web/src/components',
    'apps/web/src/hooks',
    'packages/live-editor/src',
  ])
    mkdirSync(join(folder, each), { recursive: true })
  writeFileSync(
    join(folder, 'apps/desktop/renderer/keys.ts'),
    `const SHORTCUT = 'b'
    export function onKey(event) {
      if (event.key === SHORTCUT && (event.metaKey || event.ctrlKey)) return 1
      if (event.key === 'Escape' && !event.metaKey) return 2
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return 3
      if (['j', '/'].includes(event.key)) return 4
      if (error.code === 'NOT_FOUND') return 5
      if (event.key !== 'g' || !event.metaKey) return 6
      if ((event.key === 'm' && event.metaKey) || (event.key === 'Tab' && !event.metaKey)) return 7
    }
    function other(event) {
      const SHORTCUT = 'k'
      return event.key === SHORTCUT
    }
    function editing(event) {
      const isUndo =
        event.metaKey &&
        event.key.toLowerCase() === 'z' &&
        (event.shiftKey ? options.onRedo : options.onUndo)?.()
      return isUndo
    }
    function leaving(event) {
      if (!hasLetters && (event.key === 'Q' || event.key === 'W')) return
    }
    useSingleKey('?', openHelp)
    export function isCommon(keys) {
      const key = keys.at(-1) ?? ''
      return key === 'PageUp'
    }
    function unknown(event) {
      const SHORTCUT = event.shiftKey ? 'x' : 'y'
      return event.key === SHORTCUT
    }`,
  )

  // Act
  const keys = readKeys(folder)

  // Assert
  expect([...keys.keys()].sort()).toEqual([
    '/',
    '?',
    'Escape',
    'J',
    'K',
    'Tab',
    '⇧⌘Z',
    '⌘B',
    '⌘Enter',
    '⌘G',
    '⌘M',
    '⌘Z',
  ])
})

test('a readable name does not hide another one that cannot be read', async () => {
  // Act
  const controls = await readControls(`
    function Row({ label }) { return <button>{label}</button> }
    export function Window({ names }) {
      return <><Row label="First" /><Row label={names.get('second')} /></>
    }
  `)

  // Assert
  expect(controls).toEqual([
    {
      kind: 'action',
      names: ['First'],
      unread: "Window.tsx: names.get('second')",
      at: 'Window.tsx:2',
    },
  ])
})

// Value: protects=the rows of Settings, where the name is in one part and the control in another; fails_when=a switch
// has no name, or the name of another row; no_claim=rows that link name and control in another way.
test('reads the name of a control from the row around it, which has the same id', async () => {
  // Act
  const controls = await readControls(`
    function Row({ id, label, children }) {
      return <div><label htmlFor={id}>{label}</label>{children}</div>
    }
    function SwitchRow({ id, label }) {
      return <Row id={id} label={label}><input type="checkbox" id={id} /></Row>
    }
    function SliderRow({ id, label }) {
      return <div><label htmlFor={id}>{label}</label><input type="range" id={id} /></div>
    }
    export function Window() {
      return <>
        <SwitchRow id="top" label="Keep on top" />
        <SliderRow id="size" label="Font size" />
        <div><span id="see">Window opacity</span><input type="range" aria-labelledby="see" /></div>
      </>
    }
  `)

  // Assert: the parts of the row are read after the window itself
  expect(namesIn(controls)).toEqual([
    ['Window opacity'],
    ['Font size'],
    ['Keep on top'],
  ])
})

test('a field that gets everything from outside has the names of its places', async () => {
  // Act
  const controls = await readControls(`
    function SelectField({ className, ...props }) {
      return <select {...props} className={className} />
    }
    export function Window({ id }) {
      return <>
        <label htmlFor={id}>Inside</label><SelectField id={id} />
        <label>Destination<SelectField /></label>
      </>
    }
  `)

  // Assert
  expect(namesIn(controls).map((names) => [...names].sort())).toEqual([
    ['Destination', 'Inside'],
  ])
})

test('a button that a component of its own fills has the name once', async () => {
  // Act
  const controls = await readControls(`
    import { Button } from 'some-package'
    function DownloadLink({ children }) {
      return <a href="/download">{children}Get CoreLive</a>
    }
    export function Window() {
      return <Button asChild><DownloadLink /></Button>
    }
  `)

  // Assert
  expect(controls.map(({ names, unread }) => [names, unread])).toEqual([
    [['Get CoreLive'], null],
  ])
})

test('a key and a passing note inside a button are no part of its name', async () => {
  // Act
  const controls = await readControls(`
    export function Window({ isUnsaved }) {
      return <>
        <button>Finish the line<kbd>⌘ return</kbd></button>
        <button>Daily lines{isUnsaved && <span>Not saved</span>}</button>
      </>
    }
  `)

  // Assert
  expect(namesIn(controls)).toEqual([['Finish the line'], ['Daily lines']])
})

test('reads a name that begins with a capital letter only on the screen', async () => {
  // Act
  const controls = await readControls(`
    const COLORS = ['blue', 'green']
    export function Window() {
      return <select aria-label="Color">{COLORS.map((color) => <option key={color}>{\`\${color[0]?.toUpperCase()}\${color.slice(1)}\`}</option>)}</select>
    }
  `)

  // Assert
  expect(namesIn(controls)).toEqual([['Color'], ['Blue', 'Green']])
})

test('reads every answer of a match as a name of the button', async () => {
  // Act
  const controls = await readControls(`
    export function Window({ mode }) {
      return <button>{match({ isNew: mode === 'add' }).with({ isNew: true }, () => 'Add').with({ isNew: false }, () => 'Change').otherwise(() => 'Save')}</button>
    }
  `)

  // Assert
  expect(namesIn(controls)).toEqual([['Add', 'Change', 'Save']])
})

test('a name cut at a place that only the running app knows is reported, not guessed', async () => {
  // Act
  const controls = await readControls(`
    export function Window({ length }) {
      return <><button>{'Save all lines'.slice(0, 4)}</button><button>{'Save all lines'.slice(0, length)}</button></>
    }
  `)

  // Assert
  expect(controls.map(({ names, unread }) => [names, unread])).toEqual([
    [['Save'], null],
    [[], "Window.tsx: 'Save all lines'.slice(0, length)"],
  ])
})

// Value: protects=a new setting next to a documented one; fails_when=the new one takes the title of its neighbor, so
// that nobody sees that its help is missing; no_claim=titles without the class `settings-label`.
test('a new setting does not take the title of the setting above it', async () => {
  // Act
  const controls = await readControls(`
    export function Window() {
      return <section>
        <div><h3 className="settings-label">Window size</h3><button>Restore default size</button></div>
        <input type="checkbox" aria-label="Play a tune" />
      </section>
    }
  `)

  // Assert
  expect(namesIn(controls)).toEqual([['Restore default size'], ['Play a tune']])
})

test('the title of a setting names one field, and a second field beside it keeps its own name', async () => {
  // Act
  const controls = await readControls(`
    export function Window() {
      return <div><h3 className="settings-label">Daily lines</h3><textarea /><input type="time" aria-label="Time of day" /></div>
    }
  `)

  // Assert
  expect(namesIn(controls)).toEqual([['Daily lines'], ['Time of day']])
})

test('the same function can stand twice in one text', async () => {
  // Act
  const controls = await readControls(`
    const label = () => 'Save'
    export function Window() { return <button>{\`\${label()} and \${label()}\`}</button> }
  `)

  // Assert
  expect(namesIn(controls)).toEqual([['Save and Save']])
})

test('reads the choices of a list from the constant behind it', async () => {
  // Act
  const controls = await readControls(`
    const SIZES = [{ id: 1, label: 'Small' }, { id: 2, label: 'Large' }] as const
    export function Window() {
      return <select aria-label="Size">{SIZES.map((size) => <option key={size.id}>{size.label}</option>)}</select>
    }
  `)

  // Assert
  expect(controls.map(({ kind, names }) => [kind, names])).toEqual([
    ['field', ['Size']],
    ['choice', ['Small', 'Large']],
  ])
})

// Value: protects=the check from going quiet; fails_when=a name that the script cannot read passes without a word;
// no_claim=nothing beyond protects.
test('a name that only exists while the app runs needs an entry that says so', async () => {
  // Arrange
  const page: ReferencePage = {
    slug: 'window',
    title: 'Window',
    text: '',
    unit: ['button', 'buttons'],
    groups: [{ title: 'All', entries: [] }],
  }
  const controls = await readControls(
    'export function Window({ category }) { return <button>{category.name}</button> }',
  )

  // Act
  const without = compareWindow(page, controls)
  const answered = compareWindow(
    {
      ...page,
      groups: [
        {
          title: 'All',
          entries: [
            {
              name: 'A category',
              covers: [],
              text: '',
              fromData: ['Window.tsx: category.name'],
            },
          ],
        },
      ],
    },
    controls,
  )

  // Assert
  expect(controls[0]).toMatchObject({
    names: [],
    unread: 'Window.tsx: category.name',
  })
  expect(without).toHaveLength(1)
  expect(without[0]!.at).toBe('Window.tsx:1')
  expect(answered).toEqual([])
})

// Value: protects=articles that send people to a name, a message or a page that is there; fails_when=one of them is
// gone and the check passes; no_claim=names of macOS and Chrome.
test('an article that names something that is gone fails the check', () => {
  // Act
  const problems = checkWords(
    [
      {
        page: 'undo',
        text: 'Open **Settings ▸ Undo box** with [[⌘U]], wait for “All done”, and read [more](/help/redo). __Go__ is fine.',
      },
      { page: 'undo', text: 'Press **Settings** or [[⌘,]], and see “Saved”.' },
    ],
    {
      names: new Set(['Settings']),
      keys: new Set(['⌘,']),
      texts: 'Saved on this Mac',
      addresses: new Set(['/help/undo']),
    },
  )

  // Assert
  expect(problems.map(({ text }) => text)).toEqual([
    'undo: **Undo box** is on no screen of CoreLive.',
    'undo: ⌘U is not on the page of all keys.',
    'undo: CoreLive never shows “All done”.',
    'undo: the link /help/redo leads nowhere.',
  ])
})

test('an article without a question, without a related page or with a dead one fails the check', () => {
  // Act
  const problems = checkArticles(
    [
      {
        slug: 'undo',
        question: 'Undo a line',
        answer: '',
        related: [],
        words: '',
      },
      {
        slug: 'redo',
        question: 'How do I redo?',
        answer: '',
        related: ['gone'],
        words: '',
      },
    ],
    new Set(['/help/undo', '/help/redo']),
  )

  // Assert
  expect(problems.map(({ text }) => text)).toEqual([
    'undo: the title is no question.',
    'undo: the article leads to no other page.',
    'redo: the related page gone does not exist.',
  ])
})

// Value: protects=a person who follows the numbers on a picture; fails_when=a number points at another thing than the
// step with the same number; no_claim=whether the number is drawn in the right place.
test('a number on a picture that belongs to another step or row fails the check', () => {
  // Arrange
  const article = {
    slug: 'needs-recovery',
    question: 'What does it mean?',
    answer: 'It could not open.',
    steps: ['Press **Retry**.', 'Press **Export files**.'],
    picture: 'recovery',
    related: ['undo'],
    words: '',
  } as const
  const page = {
    slug: 'live-editor',
    title: 'LiveEditor',
    text: 'All buttons.',
    picture: 'live-editor',
    unit: ['button', 'buttons'],
    groups: [
      {
        title: 'Window',
        entries: [
          { name: 'Details', text: 'Opens Details.', mark: 1 },
          { name: 'Your year', text: 'Opens your year.', mark: 2 },
        ],
      },
    ],
  } as const

  // Act
  const right = checkPictures([article], [page], (picture) =>
    picture === 'recovery'
      ? { 1: 'Retry', 2: 'Export files' }
      : { 1: 'Details', 2: 'Your year' },
  )
  const wrong = checkPictures([article], [page], (picture) =>
    picture === 'recovery' ? { 1: 'Export files' } : { 1: 'Your year' },
  )

  const lonely = checkPictures(
    [
      {
        ...article,
        picture: undefined,
        ways: [{ title: 'Later', text: 'Press it.', picture: 'recovery' }],
      },
    ],
    [],
    () => ({ 4: 'Retry' }),
  )

  // Assert
  expect(right).toEqual([])
  expect(lonely.map(({ text }) => text)).toEqual([
    'needs-recovery: the number 4 on the picture recovery points at “Retry”, but step 4 does not name it.',
  ])
  expect(wrong.map(({ text }) => text)).toEqual([
    'needs-recovery: the number 1 on the picture recovery points at “Export files”, but step 1 does not name it.',
    'live-editor: the number 1 on the picture live-editor points at “Your year”, but the row with this number does not have the name.',
    'live-editor: the row “Your year” has the number 2, which is on no picture.',
  ])
})

test('an article that explains a row that is gone, or one of another article, fails the check', () => {
  // Arrange
  const article = {
    question: 'How do I undo?',
    answer: 'Press it.',
    related: ['undo'],
    words: '',
  }

  // Act
  const problems = checkArticles(
    [
      { ...article, slug: 'one', explains: ['menus#edit-undo'] },
      {
        ...article,
        slug: 'two',
        explains: ['menus#edit-undo', 'menus#edit-gone'],
      },
    ],
    new Set(['/help/undo', '/help/reference/menus#edit-undo']),
  )

  // Assert
  expect(problems.map(({ text }) => text)).toEqual([
    'two: the row menus#edit-gone, which the article explains, does not exist.',
    'two: another article explains the row menus#edit-undo already.',
  ])
})
