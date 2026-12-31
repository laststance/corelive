/**
 * Reads the names that a person can see on the controls of a window, from its source.
 *
 * It starts at the component that draws the window and follows every component that it draws. For
 * each switch, field, choice and button it works out the visible name. Because it reads the source
 * and not a screen, it also finds the controls that only appear in rare states.
 *
 * A name that it cannot work out is returned as `unread`, and `check-help.ts` then fails. Silence
 * would turn a new kind of control into a gap that nobody notices.
 *
 * @module readWindow
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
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

/**
 * The parts from the `ui` folders and from packages that react to a person.
 * Any other part from there has to match {@link PASSIVE_PARTS}, or the check asks for a decision.
 */
const PART_KINDS: Readonly<Record<string, Kind>> = {
  AlertDialogAction: 'action',
  AlertDialogCancel: 'action',
  Button: 'action',
  Checkbox: 'field',
  CommandInput: 'field',
  CommandItem: 'action',
  DropdownMenuItem: 'action',
  DropdownMenuRadioItem: 'choice',
  DropdownMenuSubTrigger: 'action',
  Input: 'field',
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

/** Parts that only hold, show or lay out other things. A trigger draws the button inside it. */
const PASSIVE_PARTS =
  /^(AlertDialog|Avatar|Badge|Calendar|Card|Chart|Command|Dialog|DropdownMenu|Popover|Select|Sidebar|Tooltip)(Provider|Root|Portal|Trigger|Content|Header|Footer|Title|Description|Label|Separator|Group|GroupLabel|GroupContent|RadioGroup|Sub|SubContent|Menu|MenuItem|MenuSub|MenuBadge|Inset|Image|Fallback|Value|List|Container|TooltipContent|Tooltip)?$|^(Label|Progress|Skeleton|Separator)$/

/** Packages whose components draw no control with a name of its own. */
const PASSIVE_PACKAGES =
  /^(react|recharts|lucide-react|next\/image|next-themes|@clerk\/nextjs|@dnd-kit\/react|@uiw\/react-heat-map|@tanstack\/)/

/** One control, or one choice of a control. */
export interface Control {
  kind: Exclude<Kind, 'passive'>
  /** Every name it can show; empty when none could be read. */
  names: string[]
  /** The expression of a name that is only known while the app runs, such as a category. */
  unread: string | null
  /** `file:line`, relative to the repository. */
  at: string
}

/** The names of one window. */
export interface WindowNames {
  controls: Control[]
  /** Parts that this script has no rule for, as `Name in file`. */
  unknownParts: string[]
}

/** What an expression can be while the app runs. `isWhole` is false when a part stayed unknown. */
interface Values {
  values: unknown[]
  isWhole: boolean
}

const UNKNOWN: Values = { values: [], isWhole: false }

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

const joined = (parts: Values[]): Values =>
  parts.reduce<Values>(
    (all, part) => ({
      values: all.values.flatMap((left) =>
        // An unknown part is left out: "Edit" stays readable in `Edit ${name}`.
        part.values.length > 0
          ? part.values.map((right) => `${String(left)}${String(right)}`)
          : [left],
      ),
      isWhole: all.isWhole && part.isWhole,
    }),
    { values: [''], isWhole: true },
  )

const either = (...all: Values[]): Values => ({
  values: all.flatMap(({ values }) => values),
  isWhole: all.every(({ isWhole }) => isWhole),
})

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
  private readonly fileOf = new Map<ts.SourceFile, SourceFile>()
  /** Functions that are being read, so that one that calls itself ends. */
  private readonly calls = new Set<ts.Node>()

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
      const line = file.node.getLineAndCharacterOfPosition(element.getStart())
      controls.push({
        kind,
        names,
        unread,
        at: `${file.path.slice(this.repository.length + 1)}:${line.line + 1}`,
      })
    }
    return { controls, unknownParts: [...unknownParts].sort() }
  }

  /** Walks from the roots through every component that is drawn, and gathers the controls. */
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
        if (ts.isJsxOpeningLikeElement(node)) {
          const tag = node.tagName.getText()
          const kind = this.kindOf(file, node)
          if (kind === null) unknownParts.add(`${tag} in ${file.path}`)
          else if (typeof kind === 'object') {
            queue.push(...kind)
            for (const { body: used } of kind)
              this.uses.set(this.keyOf(used), [
                ...(this.uses.get(this.keyOf(used)) ?? []),
                node,
              ])
          } else if (kind !== 'passive')
            found.push({ file, element: node, kind })
        }
        ts.forEachChild(node, visit)
      }
      visit(body)
    }
    return found
  }

  /** Tells what a tag is.
   * @returns
   * - a kind: a control, or something passive
   * - components: the parts of this app that it draws, to be read next
   * - null: a part from a `ui` folder or a package without a rule
   */
  private kindOf(
    file: SourceFile,
    element: ts.JsxOpeningLikeElement,
  ): Kind | Component[] | null {
    const tag = element.tagName.getText()
    if (/^[a-z]/.test(tag))
      return (
        HTML_KINDS[tag] ??
        (this.attribute(element, 'onClick') ? 'action' : 'passive')
      )
    const own = this.componentIn(file, tag)
    if (own) return own
    const origin = this.importOf(file, tag)
    // A value from a property or a hook, such as an icon.
    if (!origin) return 'passive'
    const target = this.resolveImport(file, origin.specifier)
    // A `ui` folder holds parts in files like `button.tsx`, and components like `ThemeSelector.tsx`.
    if (
      target === null ||
      /\/(components|src)\/ui\/[a-z-]+\.tsx$/.test(target.path)
    ) {
      if (PART_KINDS[tag]) return PART_KINDS[tag]
      if (PASSIVE_PACKAGES.test(origin.specifier)) return 'passive'
      return PASSIVE_PARTS.test(tag) ? 'passive' : null
    }
    return this.componentIn(target, origin.name) ?? this.exportsOf(target)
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
      ...(title ? [async () => this.firstTextOf(title)] : []),
      ...['aria-label', 'title', 'placeholder'].map(
        (name) => async () => this.attributeValues(element, name),
      ),
    ]
    const spoken = await this.attributeValues(element, 'aria-label')
    let unread: string | null = null
    for (const [index, source] of sources.entries()) {
      const { values, isWhole } = await source()
      // A button that shows a value, such as the keys of a shortcut, has its name for screen readers.
      if (
        kind === 'action' &&
        index === 0 &&
        !isWhole &&
        spoken.values.length > 0
      )
        continue
      const names = [...new Set(values.map((value) => clean(String(value))))]
        .filter(hasLetters)
        .filter((name) => isWhole || isName(name))
      if (names.length > 0) return { names, unread: null }
      // Remember where the name would have come from, so that the help can answer for it.
      unread ??= this.dynamicTextOf(element, label)
    }
    return { names: [], unread: unread ?? element.getText() }
  }

  /** The expression that gives a control its name while the app runs. */
  private dynamicTextOf(
    element: ts.JsxOpeningLikeElement,
    label: ts.JsxElement | null,
  ): string | null {
    const expressionIn = (node: ts.Node): string | null => {
      if (ts.isJsxAttributes(node)) return null
      if (ts.isJsxExpression(node) && node.expression) {
        const held = ts.isIdentifier(node.expression)
          ? this.tagsHeldBy(node.expression)
          : null
        if (held) return expressionIn(held)
        // Tags inside a condition: the name is in one of them.
        if (hasTags(node.expression))
          return ts.forEachChild(node.expression, expressionIn) ?? null
        return node.expression.getText().replace(/\s+/g, ' ')
      }
      return ts.forEachChild(node, expressionIn) ?? null
    }
    const own = ts.isJsxElement(element.parent)
      ? element.parent.children.map(expressionIn).find((text) => text !== null)
      : null
    const inLabel = label?.children
      .map(expressionIn)
      .find((text) => text !== null)
    const ariaLabel = this.attribute(element, 'aria-label')
    return (
      own ?? inLabel ?? ariaLabel?.getText().replace(/^\{|\}$/g, '') ?? null
    )
  }

  /** The tags that a constant holds, as in `const content = <span>…</span>`. */
  private tagsHeldBy(name: ts.Identifier): ts.Node | null {
    for (let scope: ts.Node = name; scope.parent; scope = scope.parent) {
      const declaration = ts.isBlock(scope)
        ? constantIn(scope, name.text)
        : null
      const held = declaration?.initializer && unwrap(declaration.initializer)
      if (held && (ts.isJsxElement(held) || ts.isJsxFragment(held))) return held
    }
    return null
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
    if (!id) return null
    return this.findElement(
      element.getSourceFile(),
      (candidate) =>
        this.attribute(candidate.openingElement, 'htmlFor')?.getText() === id,
    )
  }

  /** The title of the setting that a control belongs to: the closest one in the blocks around it. */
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
      if (title) return title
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

  /** Reads the text inside an element, without pictures and without text only for screen readers. */
  private async textOf(element: ts.JsxOpeningLikeElement): Promise<Values> {
    return ts.isJsxElement(element.parent)
      ? joined(await this.textParts(element.parent.children))
      : UNKNOWN
  }

  /** Reads the first piece of text of a label; the explanation below it is not its name. */
  private async firstTextOf(label: ts.JsxElement): Promise<Values> {
    const parts = await this.textParts(label.children)
    return (
      parts.find(({ values }) =>
        values.some((value) => hasLetters(String(value))),
      ) ?? UNKNOWN
    )
  }

  private async textParts(
    children: readonly ts.JsxChild[] | ts.NodeArray<ts.JsxChild>,
  ): Promise<Values[]> {
    const parts: Values[] = []
    for (const child of children) {
      if (ts.isJsxText(child)) {
        // The compiler drops line breaks next to a tag and keeps other spaces.
        const text = child.text.replace(/\s*\n\s*/g, (gap, at: number) =>
          at === 0 || at + gap.length === child.text.length ? '' : ' ',
        )
        if (text) parts.push({ values: [text], isWhole: true })
      } else if (ts.isJsxExpression(child)) {
        if (child.expression) parts.push(await this.shownBy(child.expression))
      } else if (ts.isJsxElement(child)) {
        const { openingElement } = child
        const isHidden =
          this.attribute(openingElement, 'aria-hidden') !== undefined ||
          /\bsr-only\b/.test(
            this.attribute(openingElement, 'className')?.getText() ?? '',
          )
        if (!isHidden) parts.push(...(await this.textParts(child.children)))
      } else if (ts.isJsxFragment(child))
        parts.push(...(await this.textParts(child.children)))
    }
    return parts
  }

  /** Reads what an expression between tags shows; a condition can hold more tags. */
  private async shownBy(expression: ts.Expression): Promise<Values> {
    if (ts.isParenthesizedExpression(expression))
      return this.shownBy(expression.expression)
    if (ts.isConditionalExpression(expression))
      return either(
        await this.shownBy(expression.whenTrue),
        await this.shownBy(expression.whenFalse),
      )
    if (
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    )
      // Without the condition nothing stands there.
      return either(
        { values: [''], isWhole: true },
        await this.shownBy(expression.right),
      )
    if (ts.isJsxElement(expression) || ts.isJsxFragment(expression))
      return joined(await this.textParts([expression]))
    if (ts.isJsxSelfClosingElement(expression)) return UNKNOWN
    if (expression.kind === ts.SyntaxKind.NullKeyword)
      return { values: [''], isWhole: true }
    return this.valuesOf(expression)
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
  ): Promise<Values> {
    const value = this.attribute(element, name)
    if (!value) return UNKNOWN
    if (ts.isStringLiteral(value))
      return { values: [value.text], isWhole: true }
    if (!ts.isJsxExpression(value) || !value.expression) return UNKNOWN
    // `${name}: 3 entries` starts with data, so what is left is no name.
    const isDataFirst = (expression: ts.Expression): boolean =>
      ts.isTemplateExpression(expression) &&
      !hasLetters(expression.head.text) &&
      !ts.isConditionalExpression(expression.templateSpans[0]!.expression)
    if (isDataFirst(value.expression)) return UNKNOWN
    const { values, isWhole } = await this.valuesOf(value.expression)
    // `Writing category: ${name}` says the name of the control, and then its value.
    return {
      values: values.map((text) => String(text).split(': ')[0]),
      isWhole,
    }
  }

  /** Works out every value that an expression can have, as far as the source tells. */
  private async valuesOf(node: ts.Expression): Promise<Values> {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isNumericLiteral(node)
    )
      return { values: [node.text], isWhole: true }
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    )
      return this.valuesOf(node.expression)
    if (ts.isTemplateExpression(node))
      return joined([
        { values: [node.head.text], isWhole: true },
        ...(
          await Promise.all(
            node.templateSpans.map(async ({ expression, literal }) => [
              await this.valuesOf(expression),
              { values: [literal.text], isWhole: true },
            ]),
          )
        ).flat(),
      ])
    if (ts.isConditionalExpression(node))
      return either(
        await this.valuesOf(node.whenTrue),
        await this.valuesOf(node.whenFalse),
      )
    if (ts.isBinaryExpression(node)) {
      const { kind } = node.operatorToken
      if (kind === ts.SyntaxKind.AmpersandAmpersandToken)
        return this.valuesOf(node.right)
      if (
        kind === ts.SyntaxKind.QuestionQuestionToken ||
        kind === ts.SyntaxKind.BarBarToken
      )
        return either(
          await this.valuesOf(node.left),
          await this.valuesOf(node.right),
        )
      return UNKNOWN
    }
    if (ts.isArrayLiteralExpression(node)) {
      const items = await Promise.all(
        node.elements.map(async (item) => this.valuesOf(item)),
      )
      return {
        values: [items.flatMap(({ values }) => values)],
        isWhole: items.every(({ isWhole }) => isWhole),
      }
    }
    if (ts.isObjectLiteralExpression(node)) {
      const entries: [string, unknown[]][] = []
      for (const property of node.properties) {
        const value = ts.isPropertyAssignment(property)
          ? property.initializer
          : ts.isShorthandPropertyAssignment(property)
            ? property.name
            : null
        if (value)
          entries.push([
            property.name!.getText().replace(/^['"]|['"]$/g, ''),
            (await this.valuesOf(value)).values,
          ])
      }
      // An object made for each item of a list has one value for each item.
      const count = Math.max(1, ...entries.map(([, values]) => values.length))
      return {
        values: Array.from({ length: count }, (_, index) =>
          Object.fromEntries(
            entries.map(([key, values]) => [key, values[index] ?? values[0]]),
          ),
        ),
        isWhole: true,
      }
    }
    if (ts.isPropertyAccessExpression(node))
      return propertyOf(await this.valuesOf(node.expression), node.name.text)
    if (ts.isElementAccessExpression(node)) {
      const table = await this.valuesOf(node.expression)
      const { values: keys } = await this.valuesOf(node.argumentExpression)
      // With an unknown key, it can be any value of the table.
      const all = table.values.flatMap((value) =>
        Object.values(Object(value) as object),
      )
      return keys.length > 0
        ? either(...keys.map((key) => propertyOf(table, String(key))))
        : { values: all, isWhole: all.length > 0 }
    }
    if (ts.isCallExpression(node)) return this.valuesOfCall(node)
    if (ts.isIdentifier(node)) return this.valuesOfName(node)
    return UNKNOWN
  }

  /** Reads what a function of this repository can return, and what `map` makes of a list. */
  private async valuesOfCall(call: ts.CallExpression): Promise<Values> {
    const [made] = call.arguments
    if (
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === 'map' &&
      made &&
      ts.isArrowFunction(made) &&
      !ts.isBlock(made.body)
    ) {
      const { values, isWhole } = await this.valuesOf(made.body)
      return { values: [values], isWhole }
    }
    if (!ts.isIdentifier(call.expression)) return UNKNOWN
    const file = this.fileOf.get(call.getSourceFile())!
    const target = this.functionNamed(file, call.expression.text)
    if (!target || this.calls.has(target)) return UNKNOWN
    this.calls.add(target)
    try {
      const results = await Promise.all(
        returnsOf(target).map(async (result) => this.valuesOf(result)),
      )
      return results.length > 0 ? either(...results) : UNKNOWN
    } finally {
      this.calls.delete(target)
    }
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
  private async valuesOfName(name: ts.Identifier): Promise<Values> {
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
        if (parameter) return this.valuesOfParameter(scope, parameter, name)
      }
      if (ts.isBlock(scope) || ts.isSourceFile(scope)) {
        const declaration = constantIn(scope, name.text)
        if (declaration?.initializer) {
          const whole = await this.valuesOf(declaration.initializer)
          const property = propertyFor(declaration.name, name.text)
          return property === null ? whole : propertyOf(whole, property)
        }
        if (declaration) return UNKNOWN
      }
    }
    const origin = this.importOf(file, name.text)
    return origin ? this.exportedValue(file, origin) : UNKNOWN
  }

  private async valuesOfParameter(
    scope: ts.SignatureDeclaration,
    parameter: ts.ParameterDeclaration,
    name: ts.Identifier,
  ): Promise<Values> {
    const property = propertyFor(parameter.name, name.text)
    const call = scope.parent
    // `list.map((item) => …)`: the values are those of the list.
    if (
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === 'map' &&
      scope.parameters[0] === parameter
    ) {
      const { values, isWhole } = await this.valuesOf(
        call.expression.expression,
      )
      const items = {
        values: values.filter((value) => Array.isArray(value)).flat(),
        isWhole,
      }
      return property === null ? items : propertyOf(items, property)
    }
    if (property === null) return UNKNOWN
    // A property of a component: ask every place that draws it.
    const uses = this.uses.get(this.keyOf(scope)) ?? []
    const given = await Promise.all(
      uses.map(async (use) =>
        property === 'children'
          ? this.textOf(use)
          : this.attributeValues(use, property),
      ),
    )
    return given.length > 0 ? either(...given) : UNKNOWN
  }

  /** Reads an imported constant: from the source inside an app, by loading it from a shared package. */
  private async exportedValue(
    file: SourceFile,
    { specifier, name }: { specifier: string; name: string },
  ): Promise<Values> {
    const target = this.resolveImport(file, specifier)
    if (!target) return UNKNOWN
    // The shared packages hold plain values that can be loaded without an app.
    if (/\/packages\/[a-z-]+\/src\/.*\.ts$/.test(target.path)) {
      const module = (await import(pathToFileURL(target.path).href)) as object
      const value = Reflect.get(module, name) as unknown
      return value === undefined ? UNKNOWN : { values: [value], isWhole: true }
    }
    const constant = constantIn(target.node, name)
    if (constant?.initializer) return this.valuesOf(constant.initializer)
    for (const statement of target.node.statements)
      if (
        ts.isExportDeclaration(statement) &&
        statement.moduleSpecifier &&
        ts.isStringLiteral(statement.moduleSpecifier)
      ) {
        const passed =
          statement.exportClause && ts.isNamedExports(statement.exportClause)
            ? statement.exportClause.elements.find(
                (element) => element.name.text === name,
              )
            : undefined
        // `export *` passes everything on; a list passes only what it names.
        if (statement.exportClause && !passed) continue
        const value = await this.exportedValue(target, {
          specifier: statement.moduleSpecifier.text,
          name: (passed?.propertyName ?? passed?.name)?.text ?? name,
        })
        if (value.values.length > 0) return value
      }
    return UNKNOWN
  }

  /** Finds a component that a file declares under a name. */
  private componentIn(file: SourceFile, name: string): Component[] | null {
    for (const statement of file.node.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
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

  private exportsOf(file: SourceFile): Component[] {
    return file.node.statements.flatMap((statement): Component[] => {
      const names = ts.isFunctionDeclaration(statement)
        ? [statement.name?.text]
        : ts.isVariableStatement(statement)
          ? statement.declarationList.declarations.map(({ name }) =>
              name.getText(),
            )
          : ts.isExportAssignment(statement)
            ? [statement.expression.getText()]
            : []
      const isExported =
        ts.isExportAssignment(statement) ||
        (ts.canHaveModifiers(statement) &&
          ts
            .getModifiers(statement)
            ?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword))
      return isExported
        ? names
            // Components start with a capital letter; hooks and helpers draw nothing by themselves.
            .filter((name): name is string => /^[A-Z]/.test(name ?? ''))
            .flatMap((name) => this.componentIn(file, name) ?? [])
        : []
    })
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

/** Reads one property of every value that is an object. */
function propertyOf({ values, isWhole }: Values, property: string): Values {
  const inside = values
    .filter(
      (value) =>
        typeof value === 'object' && value !== null && !Array.isArray(value),
    )
    .map((value) => Reflect.get(value as object, property) as unknown)
    .filter((value) => value !== undefined)
  return { values: inside, isWhole: isWhole && inside.length > 0 }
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
