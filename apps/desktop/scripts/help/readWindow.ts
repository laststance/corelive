/**
 * Reads the names that a person can see on the controls of a window, from its source.
 *
 * It starts at the component that draws the window and follows every component, function and
 * constant with tags that it mentions. For each switch, field, choice and button it works out the
 * visible name. Because it reads the source and not a screen, it also finds the controls that only
 * appear in rare states.
 *
 * Silence would turn a new kind of control into a gap that nobody notices. So a name that it cannot
 * work out comes back as `unread`, a part without a rule as `unknownParts`, and a control that no
 * window reaches from {@link WindowReader.findUnreached}. `check-help.ts` fails for each of them.
 *
 * It does not see where on a page a control stands, and not what happens after a press.
 *
 * @module readWindow
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import ts from '@typescript/typescript6'

/** What a component of the shared UI folders is for the person who looks at it. */
type Kind = 'action' | 'field' | 'choice' | 'passive'

const HTML_KINDS: Readonly<Record<string, Kind>> = {
  a: 'action',
  button: 'action',
  summary: 'action',
  input: 'field',
  select: 'field',
  textarea: 'field',
  option: 'choice',
}

/** What an element without a tag of its own becomes through its `role`. */
const ROLE_KINDS: Readonly<Record<string, Kind>> = {
  button: 'action',
  checkbox: 'field',
  combobox: 'field',
  link: 'action',
  menuitem: 'action',
  menuitemcheckbox: 'action',
  menuitemradio: 'choice',
  option: 'choice',
  radio: 'choice',
  searchbox: 'field',
  slider: 'field',
  spinbutton: 'field',
  switch: 'field',
  tab: 'action',
  textbox: 'field',
}

/** What makes any element react to a press. Keys alone only move the focus inside a list. */
const PRESS_HANDLER =
  /^on(Click|DoubleClick|Pointer(Down|Up)|Mouse(Down|Up)|Touch(Start|End))$/

/**
 * The parts from the `ui` folders and from packages that react to a person.
 * Any other part from there has to match {@link PASSIVE_PARTS}, or the check asks for a decision.
 */
const PART_KINDS: Readonly<Record<string, Kind>> = {
  AlertDialogAction: 'action',
  AlertDialogCancel: 'action',
  Button: 'action',
  // It draws the arrows and the days itself, so an entry has to answer for it.
  Calendar: 'action',
  Checkbox: 'field',
  CommandInput: 'field',
  CommandItem: 'action',
  DropdownMenuItem: 'action',
  DropdownMenuRadioItem: 'choice',
  DropdownMenuSubTrigger: 'action',
  Input: 'field',
  Kbd: 'passive',
  Link: 'action',
  RadioGroup: 'field',
  RadioGroupItem: 'choice',
  SelectItem: 'choice',
  SelectTrigger: 'field',
  SidebarGroupAction: 'action',
  SidebarMenuButton: 'action',
  Slider: 'field',
  Switch: 'field',
  Textarea: 'field',
  ToggleGroup: 'field',
  ToggleGroupItem: 'choice',
}

/** Parts that only hold, show or lay out other things. With `asChild`, a trigger draws the button inside it. */
const PASSIVE_PARTS =
  /^(AlertDialog|Avatar|Badge|Card|Chart|Command|Dialog|DropdownMenu|Popover|Select|Sidebar|Tooltip)(Provider|Root|Portal|Trigger|Content|Header|Footer|Title|Description|Label|Separator|Group|GroupLabel|GroupContent|RadioGroup|Sub|SubContent|Menu|MenuItem|MenuSub|MenuBadge|Inset|Image|Fallback|Value|List|Container|TooltipContent|Tooltip)?$|^(Label|Progress|Skeleton|Separator)$/

/** Packages whose components draw no control with a name of its own. */
const PASSIVE_PACKAGES =
  /^(react|recharts|lucide-react|next\/image|next-themes|@clerk\/nextjs|@dnd-kit\/react|@uiw\/react-heat-map|@tanstack\/)/

/** Tags without an import that draw no control: they come from a hook, a property or React itself. */
const PASSIVE_LOCAL_TAG = /(^|\.)(\w*Icon|\w*Provider|Fragment)$/

/** One control, or one choice of a control. */
export interface Control {
  kind: Exclude<Kind, 'passive'>
  /** Every name it can show; empty when none could be read. */
  names: string[]
  /** `File.tsx: expression` of a name that is only known while the app runs, such as a category. */
  unread: string | null
  /** `file:line`, relative to the repository. */
  at: string
}

/** The names of one window. */
interface WindowNames {
  controls: Control[]
  /** Parts that this script has no rule for, as `Name in file`. */
  unknownParts: string[]
}

/** A value that the source does not tell. It stays in the list of values, so that it cannot get lost. */
class Gap {
  constructor(readonly expression: string) {}
}

/** Text with a {@link Gap} in it, such as `Edit ${name}`. */
class PartialText {
  constructor(
    readonly text: string,
    readonly gap: Gap,
  ) {}
}

/** Every value that an expression can have while the app runs. An empty list means that nothing is there. */
type Values = unknown[]

/** The key under which an object keeps a spread that cannot be read. */
const SPREAD = Symbol('spread')

const gapOf = (node: ts.Node): Values => [
  new Gap(node.getText().replace(/\s+/g, ' ')),
]

/** A component whose source is read, with the place it comes from. */
interface Component {
  file: SourceFile
  name: string
  body: ts.Node
}

interface SourceFile {
  path: string
  node: ts.SourceFile
}

/** Puts texts behind each other, in every combination. */
const joined = (parts: Values[]): Values =>
  parts.reduce<Values>(
    (all, part) =>
      all.flatMap((left) =>
        part.length === 0
          ? [left]
          : withoutStandIns(part).map((right) => {
              const text = `${readableText(left)}${readableText(right)}`
              const gap = gapIn(left) ?? gapIn(right)
              return gap ? new PartialText(text, gap) : text
            }),
      ),
    [''],
  )

/** Tells whether tags stand behind a condition, and nothing when it is false. */
const isPassing = (expression: ts.Expression): boolean => {
  const inside = unwrap(expression)
  return (
    ts.isBinaryExpression(inside) &&
    inside.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
    ts.isJsxElement(unwrap(inside.right))
  )
}

/** Leaves out what stands in for missing data, such as `Task #7` in `name ?? `Task #${id}``. */
const withoutStandIns = (values: Values): Values =>
  values.some((value) => value instanceof Gap)
    ? values.filter((value) => !(value instanceof PartialText))
    : values

const readableText = (value: unknown): string => {
  if (value instanceof PartialText) return value.text
  if (value instanceof Gap) return ''
  // A list between tags shows its items without anything between them.
  return Array.isArray(value) ? value.map(readableText).join('') : String(value)
}

const gapIn = (value: unknown): Gap | null => {
  if (value instanceof Gap) return value
  if (value instanceof PartialText) return value.gap
  return Array.isArray(value)
    ? (value.map(gapIn).find((gap) => gap !== null) ?? null)
    : null
}

/** Brings text from the source into the form that a person reads. */
const clean = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    // What is left of `Use "${value}"`.
    .replace(/["“]\s*["”]/g, '')
    .replace(/[\s(:,·–-]+$/, '')
    .trim()

const hasLetters = (text: string): boolean => /\p{L}/u.test(text)

/** Text that begins in the middle, such as `(removed)`, is what stands beside a name. */
const isName = (text: string): boolean => /^[\p{L}\p{N}]/u.test(text)

/** Reads the windows of one repository. */
export class WindowReader {
  private readonly files = new Map<string, SourceFile>()
  /** Every use of a component, so that a name given from outside can be looked up. */
  private readonly uses = new Map<string, ts.JsxOpeningLikeElement[]>()
  /** The one item of a list that a template is read for now. */
  private readonly current = new Map<ts.ParameterDeclaration, unknown>()
  private readonly fileOf = new Map<ts.SourceFile, SourceFile>()
  /** Every control that a window has, over all calls of {@link read}. */
  private readonly reached = new Set<ts.Node>()
  /** @param repository - The root folder; tests pass a copy with changes. */
  constructor(private readonly repository: string) {}

  /**
   * Reads the names of every control that the given components can draw.
   * @param roots - Pages or entry files, relative to the repository.
   * @returns The controls, and the parts without a rule.
   * @throws When a root file does not exist.
   * @example await new WindowReader(repo).read(['apps/desktop/renderer/main.tsx'])
   */
  async read(roots: readonly string[]): Promise<WindowNames> {
    this.uses.clear()
    const unknownParts = new Set<string>()
    const found = this.collect(roots, unknownParts)
    const controls: Control[] = []
    for (const { file, element, kind } of found) {
      const { names, unread } = await this.nameOf(element, kind)
      // A shared part gets its name where it is used. Only a name of its own counts here.
      if (isPart(file) && names.length === 0) continue
      controls.push({
        kind,
        names,
        unread:
          unread === null || isPart(file)
            ? null
            : `${basename(file.path)}: ${unread}`,
        at: this.placeOf(file, element),
      })
    }
    return { controls, unknownParts: [...unknownParts].sort() }
  }

  /**
   * Finds controls that {@link read} did not come to, such as a component that nothing seems to draw.
   * @param folders - Folders with windows, relative to the repository.
   * @returns `file:line` of each control; empty when every one belongs to a window.
   * @example reader.findUnreached(['apps/desktop/renderer']) // => []
   */
  findUnreached(folders: readonly string[]): string[] {
    const unreached: string[] = []
    for (const folder of folders)
      for (const path of readdirSync(join(this.repository, folder), {
        recursive: true,
        encoding: 'utf8',
      })) {
        if (!path.endsWith('.tsx') || /\.test\.|__tests__/.test(path)) continue
        const file = this.load(join(this.repository, folder, path))!
        if (isPart(file)) continue
        const visit = (node: ts.Node): void => {
          const isControl =
            ts.isJsxOpeningLikeElement(node) &&
            typeof this.kindOf(file, node) === 'string' &&
            this.kindOf(file, node) !== 'passive'
          const isMade =
            ts.isCallExpression(node) &&
            /^(React\.)?createElement$/.test(node.expression.getText())
          // `toast('Saved', { action: { label: 'Undo' } })` draws a button too.
          const isInToast =
            ts.isPropertyAssignment(node) &&
            node.name.getText() === 'action' &&
            /\blabel\b/.test(node.initializer.getText())
          if ((isControl || isMade || isInToast) && !this.reached.has(node))
            unreached.push(this.placeOf(file, node))
          ts.forEachChild(node, visit)
        }
        visit(file.node)
      }
    return unreached
  }

  private placeOf(file: SourceFile, node: ts.Node): string {
    const { line } = file.node.getLineAndCharacterOfPosition(node.getStart())
    return `${file.path.slice(this.repository.length + 1)}:${line + 1}`
  }

  /** Walks from the roots through everything that is drawn, and gathers the controls. */
  private collect(roots: readonly string[], unknownParts: Set<string>) {
    const found: {
      file: SourceFile
      element: ts.JsxOpeningLikeElement
      kind: Exclude<Kind, 'passive'>
    }[] = []
    const queue: Component[] = roots.flatMap((root) => {
      const file = this.load(join(this.repository, root))
      if (!file) throw new Error(`${root} does not exist.`)
      const components = this.exportsOf(file)
      // An entry file exports nothing and draws the window itself.
      return components.length > 0
        ? components
        : [{ file, name: root, body: file.node }]
    })
    const seen = new Set<ts.Node>()
    while (queue.length > 0) {
      const { file, body } = queue.pop()!
      if (seen.has(body)) continue
      seen.add(body)
      const visit = (node: ts.Node): void => {
        if (ts.isTypeNode(node)) return
        if (ts.isJsxOpeningLikeElement(node)) {
          const kind = this.kindOf(file, node)
          if (kind === null) {
            if (!isPart(file))
              unknownParts.add(
                `${node.tagName.getText()} in ${file.path.slice(this.repository.length + 1)}`,
              )
          } else if (typeof kind === 'object') {
            queue.push(...kind)
            for (const { body: used } of kind)
              this.uses.set(this.keyOf(used), [
                ...(this.uses.get(this.keyOf(used)) ?? []),
                node,
              ])
          } else {
            queue.push(...this.partBehind(file, node))
            if (kind !== 'passive') {
              found.push({ file, element: node, kind })
              this.reached.add(node)
            }
          }
        } else if (ts.isIdentifier(node))
          // A function, a constant or a component in a property can draw something too.
          queue.push(
            ...(this.drawnBy(file, node.text) ?? []).filter((drawn) =>
              hasTags(drawn.body),
            ),
          )
        ts.forEachChild(node, visit)
      }
      visit(body)
    }
    return found
  }

  /** The source of a part from a `ui` folder. It can draw a button of its own, such as `Close`. */
  private partBehind(
    file: SourceFile,
    element: ts.JsxOpeningLikeElement,
  ): Component[] {
    const origin = this.importOf(file, element.tagName.getText())
    const target = origin && this.resolveImport(file, origin.specifier)
    return target ? (this.exported(target, origin.name) ?? []) : []
  }

  /** Finds what a name in a file stands for: something of this file, or an import from this app. */
  private drawnBy(file: SourceFile, name: string): Component[] | null {
    const own = this.componentIn(file, name)
    if (own) return own
    const origin = this.importOf(file, name)
    const target = origin && this.resolveImport(file, origin.specifier)
    return target && !isPart(target) ? this.exported(target, origin.name) : null
  }

  /** Tells what a tag is.
   * @returns
   * - a kind: a control, or something passive
   * - components: the parts of this app that it draws, to be read next
   * - null: something without a rule
   */
  private kindOf(
    file: SourceFile,
    element: ts.JsxOpeningLikeElement,
    tag = element.tagName.getText(),
  ): Kind | Component[] | null {
    const reacts = element.attributes.properties.some(
      (property) =>
        ts.isJsxAttribute(property) &&
        PRESS_HANDLER.test(property.name.getText()),
    )
    if (/^[a-z]\w*$/.test(tag)) {
      // A field that no one can see or reach, such as the one behind a button for a calendar.
      if (this.isAlwaysHidden(element)) return 'passive'
      if (HTML_KINDS[tag]) return HTML_KINDS[tag]
      const roles = this.literalsOf(element, 'role')
      const byRole = roles.map((role) => ROLE_KINDS[role]).find(Boolean)
      return byRole ?? (reacts ? 'action' : 'passive')
    }
    const own = this.componentIn(file, tag)
    if (own) {
      const [{ body }] = own as [Component]
      const held = unwrap(body)
      // Another name for a component, as in `const Row = NativeSwitchRow`.
      if (ts.isIdentifier(held)) return this.kindOf(file, element, held.text)
      const isContext =
        ts.isCallExpression(held) && /createContext/.test(held.getText())
      return own.some((part) => this.drawsSomething(part)) || isContext
        ? own
        : null
    }
    const origin = this.importOf(file, tag)
    if (!origin) return PASSIVE_LOCAL_TAG.test(tag) ? 'passive' : null
    const target = this.resolveImport(file, origin.specifier)
    if (target === null || isPart(target)) {
      if (this.isFilledByOwnPart(file, element)) return 'passive'
      if (PART_KINDS[tag]) return PART_KINDS[tag]
      const isPassive =
        PASSIVE_PARTS.test(tag) ||
        // Clerk also has whole buttons and forms.
        (PASSIVE_PACKAGES.test(origin.specifier) &&
          !/(Button|SignIn|SignUp|UserProfile)$/.test(tag))
      if (!isPassive) return null
      const isOwnButton =
        /Trigger$/.test(tag) &&
        !/^(Sidebar|Select)Trigger$/.test(tag) &&
        !this.hasAttribute(element, 'asChild')
      return reacts || isOwnButton ? 'action' : 'passive'
    }
    return this.exported(target, origin.name)
  }

  /** `<Button asChild><DownloadLink /></Button>`: the component inside draws the control and has its name. */
  private isFilledByOwnPart(
    file: SourceFile,
    element: ts.JsxOpeningLikeElement,
  ): boolean {
    if (!this.hasAttribute(element, 'asChild') || !isAround(element))
      return false
    const inside = element.parent.children.find(
      (child) => ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child),
    )
    if (!inside) return false
    const tag = (
      ts.isJsxElement(inside) ? inside.openingElement : inside
    ).tagName.getText()
    if (!/^[A-Z]/.test(tag)) return false
    const origin = this.importOf(file, tag)
    const target = origin && this.resolveImport(file, origin.specifier)
    return origin
      ? target !== null && target !== undefined && !isPart(target)
      : this.componentIn(file, tag) !== null
  }

  /** Tells whether a component has tags, or mentions something that has. */
  private drawsSomething({ file, body }: Component): boolean {
    if (hasTags(body)) return true
    const mentions = (node: ts.Node): boolean =>
      (ts.isIdentifier(node) &&
        node.text !== 'undefined' &&
        (this.componentIn(file, node.text) !== null ||
          this.drawnBy(file, node.text) !== null) &&
        node.parent !== body.parent) ||
      (ts.forEachChild(node, (child) => mentions(child) || undefined) ?? false)
    return mentions(body)
  }

  /** The texts that an attribute can have, also when a spread brings it. */
  private literalsOf(
    element: ts.JsxOpeningLikeElement,
    name: string,
  ): string[] {
    const texts: string[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node)) texts.push(node.text)
      ts.forEachChild(node, visit)
    }
    for (const property of element.attributes.properties)
      if (ts.isJsxAttribute(property)) {
        if (property.name.getText() === name && property.initializer)
          visit(property.initializer)
      } else if (ts.isIdentifier(property.expression)) {
        const held = this.objectBehind(property.expression)
        for (const member of held?.properties ?? [])
          if (
            ts.isPropertyAssignment(member) &&
            member.name.getText().replace(/['"]/g, '') === name
          )
            visit(member.initializer)
      }
    return texts
  }

  /** The object that a constant holds or that its function returns, as in `const cellProps = { … }`. */
  private objectBehind(name: ts.Identifier): ts.ObjectLiteralExpression | null {
    for (
      let scope: ts.Node | undefined = name;
      scope;
      scope = scope.parent as ts.Node | undefined
    ) {
      if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue
      const held = constantIn(scope, name.text)?.initializer
      if (!held) continue
      const inside = unwrap(held)
      if (ts.isObjectLiteralExpression(inside)) return inside
      let found: ts.ObjectLiteralExpression | null = null
      const visit = (node: ts.Node): void => {
        if (!found && ts.isObjectLiteralExpression(node)) found = node
        else ts.forEachChild(node, visit)
      }
      visit(inside)
      return found
    }
    return null
  }

  /** Works out the names of one control. */
  private async nameOf(
    element: ts.JsxOpeningLikeElement,
    kind: Exclude<Kind, 'passive'>,
  ): Promise<{ names: string[]; unread: string | null }> {
    const label = this.linkedLabel(element, kind)
    const title = kind === 'field' ? this.settingTitle(element) : null
    // In the order in which a person would call it: what stands on the screen comes first.
    const sources: (() => Promise<Values>)[] = [
      ...(kind === 'field' ? [] : [async () => this.textOf(element)]),
      ...(label ? [async () => this.firstTextOf(label)] : []),
      ...(kind === 'field' ? [async () => this.rowLabel(element)] : []),
      ...(title ? [async () => this.firstTextOf(title)] : []),
      ...['aria-label', 'title', 'placeholder'].map(
        (name) => async () => this.attributeValues(element, name),
      ),
      // `<span className="sr-only">Close</span>` in a button with only a picture.
      ...(kind === 'field' ? [] : [async () => this.textOf(element, true)]),
    ]
    const spoken = await this.attributeValues(element, 'aria-label')
    let unread: string | null = null
    for (const [index, source] of sources.entries()) {
      const values = withoutStandIns(await source())
      const gaps = values.map(gapIn).filter((gap) => gap !== null)
      // A button that shows a value, such as the keys of a shortcut, has its name for screen readers.
      if (
        kind === 'action' &&
        index === 0 &&
        gaps.length > 0 &&
        spoken.some((value) => hasLetters(readableText(value)))
      )
        continue
      const texts = values.map((value) => ({
        name: clean(readableText(value)),
        gap: gapIn(value),
      }))
      const isReadable = ({ name, gap }: { name: string; gap: Gap | null }) =>
        hasLetters(name) && (gap === null || isName(name))
      const names = [
        ...new Set(texts.filter(isReadable).map(({ name }) => name)),
      ]
      // One readable name does not answer for another one that cannot be read.
      const lost = texts.find((text) => text.gap && !isReadable(text))?.gap
      if (names.length > 0) return { names, unread: lost?.expression ?? null }
      unread ??= lost?.expression ?? null
    }
    const given = unread === null ? await this.namesFromPlaces(element) : []
    return given.length > 0
      ? { names: given, unread: null }
      : { names: [], unread: unread ?? element.tagName.getText() }
  }

  /**
   * Reads the names of a field that gets everything from outside: `<select {...props} />` in a
   * component of its own has the name that each place gives to that component.
   */
  private async namesFromPlaces(
    element: ts.JsxOpeningLikeElement,
  ): Promise<string[]> {
    for (let scope: ts.Node = element; scope.parent; scope = scope.parent) {
      if (!ts.isFunctionLike(scope)) continue
      const pattern = scope.parameters[0]?.name
      const rest =
        pattern && ts.isObjectBindingPattern(pattern)
          ? pattern.elements.find(({ dotDotDotToken }) => dotDotDotToken)
          : undefined
      const isGiven = element.attributes.properties.some(
        (property) =>
          ts.isJsxSpreadAttribute(property) &&
          property.expression.getText() === rest?.name.getText(),
      )
      if (!rest || !isGiven) return []
      const names: string[] = []
      for (const place of this.uses.get(this.keyOf(scope)) ?? [])
        names.push(...(await this.nameOf(place, 'field')).names)
      return [...new Set(names)]
    }
    return []
  }

  /** The label that belongs to a control: around it, or linked to it by its id. */
  private linkedLabel(
    element: ts.JsxOpeningLikeElement,
    kind: Kind,
  ): ts.JsxElement | null {
    for (let node: ts.Node = element; node.parent; node = node.parent)
      if (
        // A label around a list names the list and not its choices.
        kind === 'field' &&
        ts.isJsxElement(node) &&
        node.openingElement !== element &&
        /^label$/i.test(node.openingElement.tagName.getText()) &&
        !this.attribute(node.openingElement, 'htmlFor')
      )
        return node
    const id = this.attribute(element, 'id')?.getText()
    const names = this.attribute(element, 'aria-labelledby')?.getText()
    return (
      (id && this.findNear(element, 'htmlFor', id)) ||
      (names && this.findNear(element, 'id', names)) ||
      null
    )
  }

  /** Finds the tag with this attribute, in the component around a control first and then in its file. */
  private findNear(
    element: ts.JsxOpeningLikeElement,
    attribute: string,
    value: string,
  ): ts.JsxElement | null {
    const matches = (candidate: ts.JsxElement): boolean =>
      this.attribute(candidate.openingElement, attribute)?.getText() === value
    for (let node: ts.Node = element; node.parent; node = node.parent)
      if (ts.isFunctionLike(node)) {
        const found = this.findElement(node, matches)
        if (found) return found
      }
    return this.findElement(element.getSourceFile(), matches)
  }

  /** Reads `label` of `<SettingRow id="pin" label="Keep on top"><Switch id="pin" /></SettingRow>`. */
  private async rowLabel(element: ts.JsxOpeningLikeElement): Promise<Values> {
    const id = this.attribute(element, 'id')?.getText()
    if (!id) return []
    for (let node = element.parent; node.parent; node = node.parent)
      if (
        ts.isJsxElement(node) &&
        node.openingElement !== element &&
        this.attribute(node.openingElement, 'id')?.getText() === id
      )
        return this.attributeValues(node.openingElement, 'label')
    return []
  }

  /**
   * The title of the setting that a control belongs to: the closest one in the blocks around it.
   * It names only the first field of its block. A second field needs a name of its own, and so does
   * one that stands beside the block of another control with its title.
   */
  private settingTitle(
    element: ts.JsxOpeningLikeElement,
  ): ts.JsxElement | null {
    for (let node: ts.Node = element; node.parent; node = node.parent) {
      if (!ts.isJsxElement(node)) continue
      const title = this.findElement(node, (candidate) =>
        /\bsettings-label\b/.test(
          this.attribute(candidate.openingElement, 'className')?.getText() ??
            '',
        ),
      )
      if (!title) continue
      const file = this.fileOf.get(element.getSourceFile())!
      const hasControl = (within: ts.Node): boolean =>
        (ts.isJsxOpeningLikeElement(within) &&
          this.kindOf(file, within) !== 'passive') ||
        (ts.forEachChild(within, (child) => hasControl(child) || undefined) ??
          false)
      for (
        let block: ts.Node = title.parent;
        block !== node;
        block = block.parent
      )
        // The title is about the control in its own block.
        if (ts.isJsxElement(block) && hasControl(block)) return null
      const firstField = (within: ts.Node): ts.Node | undefined =>
        ts.isJsxOpeningLikeElement(within) &&
        this.kindOf(file, within) === 'field'
          ? within
          : ts.forEachChild(within, firstField)
      return firstField(node) === element ? title : null
    }
    return null
  }

  private findElement(
    within: ts.Node,
    matches: (element: ts.JsxElement) => boolean,
  ): ts.JsxElement | null {
    if (ts.isJsxElement(within) && matches(within)) return within
    return (
      ts.forEachChild(within, (child) => this.findElement(child, matches)) ??
      null
    )
  }

  /** Reads the text inside an element, without pictures. Text only for screen readers has to be asked for. */
  private async textOf(
    element: ts.JsxOpeningLikeElement,
    withHidden = false,
  ): Promise<Values> {
    return isAround(element)
      ? joined(await this.textParts(element.parent.children, withHidden))
      : []
  }

  /** Reads the first piece of text of a label; the explanation below it is not its name. */
  private async firstTextOf(label: ts.JsxElement): Promise<Values> {
    const parts = await this.textParts(label.children)
    return (
      parts.find((values) =>
        values.some(
          (value) => value instanceof Gap || hasLetters(readableText(value)),
        ),
      ) ?? []
    )
  }

  private async textParts(
    children: readonly ts.JsxChild[] | ts.NodeArray<ts.JsxChild>,
    withHidden = false,
  ): Promise<Values[]> {
    const parts: Values[] = []
    /** What only shows sometimes, such as `{isUnsaved && <span>Not saved</span>}`. */
    const passing = new Set<Values>()
    for (const child of children) {
      if (ts.isJsxText(child)) {
        // The compiler drops line breaks next to a tag and keeps other spaces.
        const text = child.text.replace(/\s*\n\s*/g, (gap, at: number) =>
          at === 0 || at + gap.length === child.text.length ? '' : ' ',
        )
        if (text) parts.push([text])
      } else if (ts.isJsxExpression(child)) {
        if (!child.expression) continue
        const shown = await this.shownBy(child.expression)
        if (isPassing(child.expression)) passing.add(shown)
        parts.push(shown)
      } else if (ts.isJsxElement(child)) {
        const { openingElement } = child
        // The key that does the same has its own page.
        if (/^kbd$/i.test(openingElement.tagName.getText())) continue
        // The choices of a list inside its label are no part of the label.
        if (HTML_KINDS[openingElement.tagName.getText()] === 'field') continue
        const isHidden =
          this.isAlwaysHidden(openingElement) ||
          (!withHidden &&
            /\bsr-only\b/.test(
              this.attribute(openingElement, 'className')?.getText() ?? '',
            ))
        if (!isHidden)
          parts.push(...(await this.textParts(child.children, withHidden)))
      } else if (ts.isJsxFragment(child))
        parts.push(...(await this.textParts(child.children, withHidden)))
    }
    const lasting = parts.filter((part) => !passing.has(part))
    return lasting.some((part) =>
      part.some((value) => hasLetters(readableText(value))),
    )
      ? lasting
      : parts
  }

  /** Reads what an expression between tags shows; a condition can hold more tags. */
  private async shownBy(expression: ts.Expression): Promise<Values> {
    if (ts.isParenthesizedExpression(expression))
      return this.shownBy(expression.expression)
    if (ts.isConditionalExpression(expression))
      return [
        ...(await this.shownBy(expression.whenTrue)),
        ...(await this.shownBy(expression.whenFalse)),
      ]
    if (
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    )
      // Without the condition nothing stands there.
      return ['', ...(await this.shownBy(expression.right))]
    if (ts.isJsxElement(expression) || ts.isJsxFragment(expression))
      return joined(await this.textParts([expression]))
    // A picture, or a component whose text belongs to itself.
    if (ts.isJsxSelfClosingElement(expression)) return ['']
    if (expression.kind === ts.SyntaxKind.NullKeyword) return ['']
    return this.valuesOf(expression)
  }

  /** Tells whether `aria-hidden` hides an element in every state, and not only in some. */
  private isAlwaysHidden(element: ts.JsxOpeningLikeElement): boolean {
    if (!this.hasAttribute(element, 'aria-hidden'))
      // `<input {...hidden} />` with a constant that says it.
      return element.attributes.properties.some(
        (property) =>
          ts.isJsxSpreadAttribute(property) &&
          ts.isIdentifier(property.expression) &&
          this.objectBehind(property.expression)?.properties.some(
            (member) =>
              ts.isPropertyAssignment(member) &&
              /^['"]aria-hidden['"]$/.test(member.name.getText()) &&
              /^(['"]?)true\1$/.test(member.initializer.getText()),
          ),
      )
    const value = this.attribute(element, 'aria-hidden')
    // `<svg aria-hidden />`
    if (value === undefined) return true
    return /^(["']true["']|\{\s*(true|["']true["'])\s*\})$/.test(
      value.getText(),
    )
  }

  private hasAttribute(
    element: ts.JsxOpeningLikeElement,
    name: string,
  ): boolean {
    return element.attributes.properties.some(
      (property) =>
        ts.isJsxAttribute(property) && property.name.getText() === name,
    )
  }

  private attribute(
    element: ts.JsxOpeningLikeElement,
    name: string,
  ): ts.JsxAttributeValue | undefined {
    for (const property of element.attributes.properties)
      if (ts.isJsxAttribute(property) && property.name.getText() === name)
        return property.initializer
    return undefined
  }

  private async attributeValues(
    element: ts.JsxOpeningLikeElement,
    name: string,
    reading: Reading = new Set(),
  ): Promise<Values> {
    const value = this.attribute(element, name)
    if (!value) {
      const given: Values = []
      for (const property of element.attributes.properties)
        // `<Row {...row} />` can bring the name with it.
        if (ts.isJsxSpreadAttribute(property))
          given.push(
            ...propertyOf(
              await this.valuesOf(property.expression, reading),
              name,
            ),
          )
      return given
    }
    if (ts.isStringLiteral(value)) return [value.text]
    if (!ts.isJsxExpression(value) || !value.expression) return gapOf(value)
    // `${name}: 3 entries` starts with data, so what is left is no name.
    const { expression } = value
    if (
      ts.isTemplateExpression(expression) &&
      !hasLetters(expression.head.text) &&
      !ts.isConditionalExpression(expression.templateSpans[0]!.expression)
    )
      return gapOf(expression)
    // `Writing category: ${name}` says the name of the control, and then its value.
    return (await this.valuesOf(expression, reading)).map((text) =>
      typeof text === 'string'
        ? text.split(': ')[0]
        : text instanceof PartialText
          ? new PartialText(text.text.split(': ')[0]!, text.gap)
          : text,
    )
  }

  /**
   * Works out every value that an expression can have, as far as the source tells.
   * @param reading - The functions on the way here, so that one that calls itself ends.
   */
  private async valuesOf(
    node: ts.Expression,
    reading: Reading = new Set(),
  ): Promise<Values> {
    const read = async (inside: ts.Expression): Promise<Values> =>
      this.valuesOf(inside, reading)
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isNumericLiteral(node)
    )
      return [node.text]
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    )
      return read(node.expression)
    if (ts.isTemplateExpression(node)) {
      const repeated = this.repeatedItem(node)
      if (repeated && !this.current.has(repeated.parameter)) {
        const texts: Values = []
        for (const item of itemsIn(await read(repeated.list))) {
          this.current.set(repeated.parameter, item)
          texts.push(...(await read(node)))
        }
        this.current.delete(repeated.parameter)
        return texts
      }
      const parts: Values[] = [[node.head.text]]
      for (const { expression, literal } of node.templateSpans)
        parts.push(await read(expression), [literal.text])
      return joined(parts)
    }
    if (ts.isConditionalExpression(node))
      return [...(await read(node.whenTrue)), ...(await read(node.whenFalse))]
    if (ts.isBinaryExpression(node)) {
      const { kind } = node.operatorToken
      if (kind === ts.SyntaxKind.AmpersandAmpersandToken)
        return read(node.right)
      if (
        kind === ts.SyntaxKind.QuestionQuestionToken ||
        kind === ts.SyntaxKind.BarBarToken
      )
        return [...(await read(node.left)), ...(await read(node.right))]
      if (kind === ts.SyntaxKind.PlusToken)
        return joined([await read(node.left), await read(node.right)])
      return gapOf(node)
    }
    // Neither shows anything.
    if (
      node.kind === ts.SyntaxKind.NullKeyword ||
      (ts.isIdentifier(node) && node.text === 'undefined')
    )
      return []
    if (
      ts.isJsxElement(node) ||
      ts.isJsxFragment(node) ||
      ts.isJsxSelfClosingElement(node)
    )
      return this.shownBy(node)
    if (ts.isArrayLiteralExpression(node)) {
      const items: Values = []
      for (const item of node.elements)
        items.push(
          ...(ts.isSpreadElement(item)
            ? itemsIn(await read(item.expression))
            : await read(item)),
        )
      return [items]
    }
    if (ts.isObjectLiteralExpression(node))
      return this.valuesOfObject(node, read)
    if (ts.isPropertyAccessExpression(node))
      return propertyOf(await read(node.expression), node.name.text, node)
    if (ts.isElementAccessExpression(node)) {
      const table = await read(node.expression)
      const keys = (await read(node.argumentExpression)).filter(
        (key) => gapIn(key) === null,
      )
      if (keys.length > 0)
        return keys.flatMap((key) =>
          table.flatMap((value) =>
            typeof value === 'string'
              ? [value[Number(key)] ?? '']
              : propertyOf([value], String(key), node),
          ),
        )
      // With an unknown key, it can be any value of the table.
      return table.flatMap((value) =>
        value instanceof Gap ? gapOf(node) : Object.values(Object(value)),
      )
    }
    if (ts.isCallExpression(node)) return this.valuesOfCall(node, reading)
    if (ts.isIdentifier(node)) return this.valuesOfName(node, reading)
    return gapOf(node)
  }

  /** Reads an object. One that is made for each item of a list has one value for each item. */
  private async valuesOfObject(
    node: ts.ObjectLiteralExpression,
    read: (inside: ts.Expression) => Promise<Values>,
  ): Promise<Values> {
    const members: [string | symbol, Values][] = []
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        members.push(
          ...spreadMembers(
            await read(property.expression),
            members,
            property.expression,
          ),
        )
        continue
      }
      const value = ts.isPropertyAssignment(property)
        ? property.initializer
        : ts.isShorthandPropertyAssignment(property)
          ? property.name
          : null
      if (value)
        members.push([
          property.name.getText().replace(/^['"]|['"]$/g, ''),
          ts.isArrowFunction(value) || ts.isFunctionExpression(value)
            ? gapOf(value)
            : await read(value),
        ])
    }
    const count = Math.max(1, ...members.map(([, values]) => values.length))
    return Array.from({ length: count }, (_, index) =>
      Object.fromEntries(
        members
          .filter(([, values]) => values.length > 0)
          .map(([key, values]) => [key, values[index] ?? values[0]]),
      ),
    )
  }

  /** Reads what a function of this repository can return, and what the methods of a list make of it. */
  private async valuesOfCall(
    call: ts.CallExpression,
    reading: Reading,
  ): Promise<Values> {
    const [made] = call.arguments
    if (ts.isPropertyAccessExpression(call.expression)) {
      const { expression: list, name } = call.expression
      if (name.text === 'toUpperCase' || name.text === 'slice') {
        const ends = call.arguments.map((end) => Number(end.getText()))
        // A place that only the running app knows makes a name that nobody can read here.
        if (ends.some(Number.isNaN)) return gapOf(call)
        return (await this.valuesOf(list, reading)).map((value) =>
          typeof value !== 'string'
            ? value
            : name.text === 'slice'
              ? value.slice(...ends)
              : value.toUpperCase(),
        )
      }
      if (name.text === 'filter' || name.text === 'toSorted')
        return this.valuesOf(list, reading)
      // `match(state).with({ isNew: true }, () => 'Add').otherwise(() => 'Save')`: each answer is possible.
      if (/^(with|otherwise)$/.test(name.text)) {
        const answer = call.arguments.at(-1)
        const earlier =
          ts.isCallExpression(list) && list.expression.getText() !== 'match'
            ? await this.valuesOfCall(list, reading)
            : []
        if (!answer || !ts.isArrowFunction(answer)) return gapOf(call)
        for (const result of returnsOf(answer))
          earlier.push(...(await this.valuesOf(result, reading)))
        return earlier
      }
      // Any item can be the one.
      if (name.text === 'find')
        return itemsIn(await this.valuesOf(list, reading))
      if (
        /^(map|flatMap)$/.test(name.text) &&
        made &&
        ts.isArrowFunction(made)
      ) {
        const items: Values = []
        for (const result of returnsOf(made))
          items.push(...(await this.valuesOf(result, reading)))
        return [name.text === 'flatMap' ? items.flat() : items]
      }
      if (list.getText() === 'Object' && name.text === 'values' && made)
        return [
          (await this.valuesOf(made, reading)).flatMap((value) =>
            value instanceof Gap ? [value] : Object.values(Object(value)),
          ),
        ]
      return gapOf(call)
    }
    if (!ts.isIdentifier(call.expression)) return gapOf(call)
    const file = this.fileOf.get(call.getSourceFile())!
    const target = this.functionNamed(file, call.expression.text)
    if (!target || reading.has(target)) return gapOf(call)
    // Only the way to here counts: the same function can stand twice in one text.
    const onTheWay = new Set([...reading, target])
    const results: Values = []
    for (const result of returnsOf(target))
      results.push(...(await this.valuesOf(result, onTheWay)))
    return results.length > 0 ? results : gapOf(call)
  }

  /** Finds a function by its name, in this file or where the file imports it from. */
  private functionNamed(
    file: SourceFile,
    name: string,
  ): ts.FunctionLikeDeclaration | null {
    for (const statement of file.node.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
        return statement
      const constant = ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.find(
            (declaration) => declaration.name.getText() === name,
          )?.initializer
        : undefined
      if (
        constant &&
        (ts.isArrowFunction(constant) || ts.isFunctionExpression(constant))
      )
        return constant
    }
    const origin = this.importOf(file, name)
    const target = origin && this.resolveImport(file, origin.specifier)
    return target ? this.functionNamed(target, origin.name) : null
  }

  /** Follows a name to its constant, its import, its list, or the places that give it from outside. */
  private async valuesOfName(
    name: ts.Identifier,
    reading: Reading,
  ): Promise<Values> {
    const file = this.fileOf.get(name.getSourceFile())!
    for (
      let scope: ts.Node | undefined = name;
      scope;
      scope = scope.parent as ts.Node | undefined
    ) {
      if (ts.isFunctionLike(scope)) {
        const parameter = scope.parameters.find((candidate) =>
          declares(candidate.name, name.text),
        )
        if (parameter)
          return this.valuesOfParameter(scope, parameter, name, reading)
      }
      if (ts.isBlock(scope) || ts.isSourceFile(scope)) {
        const declaration = constantIn(scope, name.text)
        if (declaration?.initializer && !reading.has(declaration)) {
          const whole = await this.valuesOf(
            declaration.initializer,
            new Set([...reading, declaration]),
          )
          const property = propertyFor(declaration.name, name.text)
          if (property !== null) return propertyOf(whole, property, name)
          return ts.isIdentifier(declaration.name) ? whole : gapOf(name)
        }
        if (declaration) return gapOf(name)
      }
    }
    const origin = this.importOf(file, name.text)
    return origin
      ? ((await this.exportedValue(file, origin, reading)) ?? gapOf(name))
      : gapOf(name)
  }

  /** Finds the item of a list that a template uses more than once, as in `${x[0]}${x.slice(1)}`. */
  private repeatedItem(
    template: ts.TemplateExpression,
  ): { parameter: ts.ParameterDeclaration; list: ts.Expression } | null {
    for (let scope: ts.Node = template; scope.parent; scope = scope.parent) {
      const call = scope.parent
      if (
        !ts.isArrowFunction(scope) ||
        !ts.isCallExpression(call) ||
        !ts.isPropertyAccessExpression(call.expression) ||
        !/^(map|flatMap)$/.test(call.expression.name.text)
      )
        continue
      const [parameter] = scope.parameters
      if (!parameter || !ts.isIdentifier(parameter.name)) continue
      const { text } = parameter.name
      const parts = template.templateSpans.filter(({ expression }) =>
        new RegExp(`^${text}\\b`).test(expression.getText()),
      )
      if (parts.length > 1)
        return { parameter, list: call.expression.expression }
    }
    return null
  }

  private async valuesOfParameter(
    scope: ts.SignatureDeclaration,
    parameter: ts.ParameterDeclaration,
    name: ts.Identifier,
    reading: Reading,
  ): Promise<Values> {
    if (this.current.has(parameter)) return [this.current.get(parameter)]
    const property = propertyFor(parameter.name, name.text)
    const call = scope.parent
    // `list.map((item) => …)`: the values are those of the list.
    if (
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      /^(map|flatMap)$/.test(call.expression.name.text) &&
      scope.parameters[0] === parameter
    ) {
      const items = itemsIn(
        await this.valuesOf(call.expression.expression, reading),
      )
      if (property !== null) return propertyOf(items, property, name)
      return ts.isIdentifier(parameter.name) ? items : gapOf(name)
    }
    if (property === null) return gapOf(name)
    // A property of a component: ask every place that draws it.
    const uses = this.uses.get(this.keyOf(scope)) ?? []
    if (uses.length === 0 || reading.has(parameter)) return gapOf(name)
    const onTheWay = new Set([...reading, parameter])
    const given: Values = []
    for (const use of uses) {
      const values =
        property === 'children' && isAround(use)
          ? joined(await this.textParts(use.parent.children))
          : await this.attributeValues(use, property, onTheWay)
      if (values.length > 0) given.push(...values)
      else {
        const first = defaultFor(parameter.name, name.text)
        if (first) given.push(...(await this.valuesOf(first, onTheWay)))
      }
    }
    return given
  }

  /** Reads an imported constant: from the source inside an app, by loading it from a shared package. */
  private async exportedValue(
    file: SourceFile,
    { specifier, name }: { specifier: string; name: string },
    reading: Reading,
  ): Promise<Values | null> {
    const target = this.resolveImport(file, specifier)
    if (!target) return null
    // The shared packages hold plain values that can be loaded without an app.
    if (/\/packages\/[a-z-]+\/src\/.*\.ts$/.test(target.path)) {
      const module = (await import(pathToFileURL(target.path).href)) as object
      const value = Reflect.get(module, name) as unknown
      return value === undefined ? null : [value]
    }
    const constant = constantIn(target.node, name)
    if (constant?.initializer)
      return this.valuesOf(constant.initializer, reading)
    for (const { from, name: inside } of passedOn(target, name)) {
      const value = await this.exportedValue(
        target,
        { specifier: from, name: inside },
        reading,
      )
      if (value) return value
    }
    return null
  }

  /** Finds a function, class or constant that a file declares under a name. */
  private componentIn(file: SourceFile, name: string): Component[] | null {
    for (const statement of file.node.statements) {
      if (
        (ts.isFunctionDeclaration(statement) ||
          ts.isClassDeclaration(statement)) &&
        statement.name?.text === name
      )
        return [{ file, name, body: statement }]
      if (ts.isVariableStatement(statement))
        for (const declaration of statement.declarationList.declarations)
          if (declaration.name.getText() === name && declaration.initializer) {
            const loaded = this.loadedLater(file, declaration.initializer)
            return [
              { file, name, body: declaration.initializer },
              ...loaded.flatMap((target) => this.exportsOf(target)),
            ]
          }
    }
    return null
  }

  /** Finds what a file offers under a name, also when it only passes it on. */
  private exported(file: SourceFile, name: string): Component[] | null {
    for (const statement of file.node.statements) {
      const isDefault =
        name === 'default' &&
        (ts.isExportAssignment(statement) ||
          (ts.isFunctionDeclaration(statement) &&
            statement.modifiers?.some(
              ({ kind }) => kind === ts.SyntaxKind.DefaultKeyword,
            )))
      if (!isDefault) continue
      if (!ts.isExportAssignment(statement))
        return [{ file, name, body: statement }]
      const held = unwrap(statement.expression)
      return ts.isIdentifier(held)
        ? this.drawnBy(file, held.text)
        : [{ file, name, body: held }]
    }
    const own = this.componentIn(file, name)
    if (own) return own
    for (const { from, name: inside } of passedOn(file, name)) {
      const target = from === '' ? file : this.resolveImport(file, from)
      const found =
        target &&
        (from === ''
          ? this.drawnBy(file, inside)
          : this.exported(target, inside))
      if (found) return found
    }
    return null
  }

  /** Files that `import()` brings in, for components that are loaded when they are needed. */
  private loadedLater(file: SourceFile, node: ts.Node): SourceFile[] {
    const files: SourceFile[] = []
    const visit = (child: ts.Node): void => {
      const [argument] = ts.isCallExpression(child) ? child.arguments : []
      if (
        ts.isCallExpression(child) &&
        child.expression.kind === ts.SyntaxKind.ImportKeyword &&
        argument &&
        ts.isStringLiteral(argument)
      ) {
        const target = this.resolveImport(file, argument.text)
        if (target) files.push(target)
      }
      ts.forEachChild(child, visit)
    }
    visit(node)
    return files
  }

  /** Everything with a capital letter that a file offers. Hooks and helpers draw nothing by themselves. */
  private exportsOf(file: SourceFile): Component[] {
    const names = file.node.statements.flatMap((statement): string[] => {
      if (ts.isExportAssignment(statement)) return ['default']
      if (ts.isExportDeclaration(statement))
        return statement.exportClause &&
          ts.isNamedExports(statement.exportClause)
          ? statement.exportClause.elements.map(({ name }) => name.text)
          : []
      const modifiers = ts.canHaveModifiers(statement)
        ? (ts.getModifiers(statement) ?? []).map(({ kind }) => kind)
        : []
      if (!modifiers.includes(ts.SyntaxKind.ExportKeyword)) return []
      if (modifiers.includes(ts.SyntaxKind.DefaultKeyword)) return ['default']
      if (
        ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement)
      )
        return [statement.name?.text ?? '']
      return ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.map(({ name }) =>
            name.getText(),
          )
        : []
    })
    return names
      .filter((name) => /^([A-Z]|default$)/.test(name))
      .flatMap((name) => this.exported(file, name) ?? [])
  }

  private keyOf(node: ts.Node): string {
    // A constant can hold its component as a named function.
    const component = unwrap(node)
    return `${component.getSourceFile().fileName}:${component.getStart()}`
  }

  private importOf(
    file: SourceFile,
    name: string,
  ): { specifier: string; name: string } | null {
    for (const statement of file.node.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier)
      )
        continue
      const specifier = statement.moduleSpecifier.text
      const clause = statement.importClause
      if (clause?.name?.text === name) return { specifier, name: 'default' }
      const bindings = clause?.namedBindings
      if (bindings && ts.isNamedImports(bindings))
        for (const element of bindings.elements)
          if (element.name.text === name)
            return {
              specifier,
              name: (element.propertyName ?? element.name).text,
            }
    }
    return null
  }

  /** Finds the file of an import; null for a package that is not part of this repository. */
  private resolveImport(
    from: SourceFile,
    specifier: string,
  ): SourceFile | null {
    const [, scope, inside] =
      /^@corelive\/(live-editor|desktop-contract)\/(.+)$/.exec(specifier) ?? []
    const base = specifier.startsWith('.')
      ? resolve(dirname(from.path), specifier)
      : specifier.startsWith('@/')
        ? join(this.repository, 'apps/web/src', specifier.slice(2))
        : null
    if (scope && inside) return this.load(this.packageFile(scope, inside))
    if (base === null) return null
    for (const ending of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
      const file = this.load(base + ending)
      if (file) return file
    }
    return null
  }

  /** Finds the file that a shared package offers under a name, as its `package.json` says. */
  private packageFile(scope: string, name: string): string {
    const root = join(this.repository, 'packages', scope)
    const { exports } = JSON.parse(
      readFileSync(join(root, 'package.json'), 'utf8'),
    ) as { exports: Record<string, string> }
    const exact = exports[`./${name}`]
    if (exact) return join(root, exact)
    for (const [pattern, target] of Object.entries(exports)) {
      const [before = '', after] = pattern.split('*')
      if (after !== undefined && `./${name}`.startsWith(before))
        return join(root, target.replace('*', name.slice(before.length - 2)))
    }
    return join(root, name)
  }

  private load(path: string): SourceFile | null {
    const known = this.files.get(path)
    if (known) return known
    if (!existsSync(path)) return null
    const node = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const file = { path, node }
    this.files.set(path, file)
    this.fileOf.set(node, file)
    return file
  }
}

/** Tells whether a tag has children, as `<b>…</b>` and not as `<b />`. */
const isAround = (
  element: ts.JsxOpeningLikeElement,
): element is ts.JsxOpeningElement & { parent: ts.JsxElement } =>
  ts.isJsxOpeningElement(element)

/** The functions, constants and parameters on the way to a value. */
type Reading = ReadonlySet<ts.Node>

/** A `ui` folder holds parts in files like `button.tsx`, and components like `ThemeSelector.tsx`. */
const isPart = ({ path }: SourceFile): boolean =>
  /\/(components|src)\/ui\/[a-z-]+\.tsx$/.test(path)

/** The items of every list among the values. */
const itemsIn = (lists: Values): Values =>
  lists.flatMap((list) => (Array.isArray(list) ? (list as Values) : [list]))

/** Lists where a file gets a name from that it passes on.
 * @returns For each candidate the file, with an empty text for this file itself, and the name there.
 * @example passedOn(file, 'Row') // => [{ from: './Row', name: 'NativeRow' }]
 */
function passedOn(
  file: SourceFile,
  name: string,
): { from: string; name: string }[] {
  return file.node.statements.flatMap((statement) => {
    if (!ts.isExportDeclaration(statement)) return []
    const from =
      statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
        ? statement.moduleSpecifier.text
        : ''
    if (!statement.exportClause) return [{ from, name }]
    if (!ts.isNamedExports(statement.exportClause)) return []
    return statement.exportClause.elements
      .filter((element) => element.name.text === name)
      .map((element) => ({
        from,
        name: (element.propertyName ?? element.name).text,
      }))
  })
}

/** Takes the brackets and type notes off an expression, and the declaration off a function. */
function unwrap(node: ts.Node): ts.Node {
  return ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
    ? unwrap(node.expression)
    : node
}

/** Tells whether a parameter or a pattern introduces a name. */
function declares(pattern: ts.BindingName, name: string): boolean {
  return ts.isIdentifier(pattern)
    ? pattern.text === name
    : pattern.elements.some(
        (element) =>
          ts.isBindingElement(element) && declares(element.name, name),
      )
}

/** Finds a constant that a block or a file declares directly. */
function constantIn(
  scope: ts.Block | ts.SourceFile,
  name: string,
): ts.VariableDeclaration | null {
  for (const statement of scope.statements)
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (declares(declaration.name, name)) return declaration
  return null
}

/** Tells whether an expression holds tags. */
function hasTags(node: ts.Node): boolean {
  return (
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    (ts.forEachChild(node, (child) => hasTags(child) || undefined) ?? false)
  )
}

/** Reads one property of every value that is an object.
 * @param node - The expression, for the message when a value is not known.
 */
function propertyOf(values: Values, property: string, node?: ts.Node): Values {
  return values.flatMap((value): Values => {
    if (value instanceof Gap)
      return node ? gapOf(node) : [new Gap(`${value.expression}.${property}`)]
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return []
    if (property in value) {
      const inside: unknown = Reflect.get(value, property)
      return inside === undefined ? [] : [inside]
    }
    // The property can be in a part of the object that is not known.
    return SPREAD in value ? [Reflect.get<object, symbol>(value, SPREAD)] : []
  })
}

/**
 * Reads what `...row` adds to an object.
 *
 * Each object of a list brings its own value for a key, in the order of the list. One without the
 * key leaves the value that was there before.
 */
function spreadMembers(
  all: Values,
  before: readonly [string | symbol, Values][],
  source: ts.Expression,
): [string | symbol, Values][] {
  const objects = all.filter(
    (held): held is object =>
      typeof held === 'object' && held !== null && !gapIn(held),
  )
  const keys = [...new Set(objects.flatMap((held) => Object.keys(held)))]
  return [
    ...keys.map((key): [string, Values] => {
      const known = before.filter(([name]) => name === key).at(-1)?.[1] ?? []
      return [
        key,
        objects.map((held, index) =>
          key in held
            ? (Reflect.get(held, key) as unknown)
            : (known[index] ?? known[0]),
        ),
      ]
    }),
    ...(objects.length < all.length
      ? [[SPREAD, gapOf(source)] satisfies [symbol, Values]]
      : []),
  ]
}

/** The value that a pattern gives a name when nobody passes one.
 * @example defaultFor(pattern, 'label') // => the expression 'Save' in `{ label = 'Save' }`
 */
function defaultFor(
  pattern: ts.BindingName,
  name: string,
): ts.Expression | null {
  return ts.isObjectBindingPattern(pattern)
    ? (pattern.elements.find((candidate) => candidate.name.getText() === name)
        ?.initializer ?? null)
    : null
}

/** The property that a pattern takes a name from; null when the name is the whole value.
 * @example propertyFor(pattern, 'id') // => 'family' for `{ family: id }`
 */
function propertyFor(pattern: ts.BindingName, name: string): string | null {
  if (!ts.isObjectBindingPattern(pattern)) return null
  const element = pattern.elements.find(
    (candidate) => candidate.name.getText() === name,
  )
  return element ? (element.propertyName ?? element.name).getText() : null
}

/** Lists what a function returns, without the functions inside it. */
function returnsOf(target: ts.FunctionLikeDeclaration): ts.Expression[] {
  if (!target.body) return []
  if (!ts.isBlock(target.body)) return [target.body]
  const found: ts.Expression[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return
    if (ts.isReturnStatement(node) && node.expression)
      found.push(node.expression)
    ts.forEachChild(node, visit)
  }
  visit(target.body)
  return found
}
