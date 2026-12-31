/**
 * Finds the keys that the windows listen for, from their source.
 *
 * Menus and shortcuts have their own readers. This one finds comparisons such as `event.key === 'k'`.
 * With ⌘ or not is read from the same condition, such as `event.key === 'b' && event.metaKey`.
 *
 * @module readKeys
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import ts from '@typescript/typescript6'

/** Files that handle keys for the whole window or page. */
const FOLDERS = [
  'apps/desktop/renderer',
  'apps/web/src/app/(account)/(main)',
  'apps/web/src/components',
  'apps/web/src/hooks',
  'packages/live-editor/src',
]

/** `KeyJ` and `j` are the same key. */
const nameOfKey = (value: string): string =>
  value
    .replace(/^Key(?=[A-Z]$)/, '')
    .replace(/^[a-z]$/, (key) => key.toUpperCase())

/** Tells whether an expression reads the key of a keyboard event. */
const isKeyOf = (node: ts.Expression): boolean =>
  /(^|\.)(key|code)(\.toLowerCase\(\))?$/.test(node.getText()) &&
  !(ts.isIdentifier(node) && isWorkedOut(node))

/** Tells whether a constant is made in the code, such as `const key = parts.at(-1)`. No keyboard sent it. */
function isWorkedOut(name: ts.Identifier): boolean {
  for (let scope: ts.Node = name; scope.parent; scope = scope.parent) {
    const around = scope.parent
    if (!ts.isBlock(around)) continue
    for (const statement of around.statements)
      if (
        ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(
          ({ name: each }) => ts.isIdentifier(each) && each.text === name.text,
        )
      )
        return true
  }
  return false
}

/**
 * Tells whether the condition around a comparison also asks for ⌘.
 *
 * `key === 'b' && metaKey` does. So does `key !== 'Enter' || !metaKey`, because it leaves out
 * everything else. What is in another branch of the condition belongs to another key.
 */
function needsCommand(comparison: ts.Node): boolean {
  const isForOtherKeys =
    ts.isBinaryExpression(comparison) &&
    comparison.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
  const together = isForOtherKeys
    ? ts.SyntaxKind.BarBarToken
    : ts.SyntaxKind.AmpersandAmpersandToken
  for (
    let part = comparison;
    ts.isBinaryExpression(part.parent) ||
    ts.isParenthesizedExpression(part.parent);
    part = part.parent
  ) {
    const { parent } = part
    if (
      !ts.isBinaryExpression(parent) ||
      parent.operatorToken.kind !== together
    )
      continue
    const other = (parent.left === part ? parent.right : parent.left).getText()
    if (!/\bmetaKey\b/.test(other)) continue
    const isWithoutCommand = /!\s*(\w+\.)?metaKey\b|!\([^()]*\bmetaKey\b/.test(
      other,
    )
    return isWithoutCommand === isForOtherKeys
  }
  return false
}

/** Tells whether a key is only left alone, as in `if (!hasLetters && key === 'j') return`. */
function isIgnored(comparison: ts.BinaryExpression): boolean {
  if (comparison.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken)
    return false
  let condition: ts.Node = comparison
  while (
    ts.isBinaryExpression(condition.parent) ||
    ts.isParenthesizedExpression(condition.parent)
  )
    condition = condition.parent
  const statement = condition.parent
  return (
    ts.isIfStatement(statement) &&
    statement.expression === condition &&
    ts.isReturnStatement(statement.thenStatement) &&
    !statement.thenStatement.expression
  )
}

/** Tells whether the condition around a comparison does something else with ⇧. */
function hasShiftVariant(comparison: ts.Node): boolean {
  let condition = comparison
  while (
    ts.isBinaryExpression(condition.parent) ||
    ts.isParenthesizedExpression(condition.parent)
  )
    condition = condition.parent
  return /\bshiftKey\s*\?/.test(condition.getText())
}

/** Finds the text of a constant, in the function around a place first and then in the file. */
function textOfConstant(name: ts.Node): string | undefined {
  for (let scope: ts.Node = name; scope.parent; scope = scope.parent) {
    const around = scope.parent
    if (!ts.isBlock(around) && !ts.isSourceFile(around)) continue
    for (const statement of around.statements)
      if (ts.isVariableStatement(statement))
        for (const { name: each, initializer } of statement.declarationList
          .declarations)
          // The closest one counts, also when it has no text that can be read.
          if (each.getText() === name.getText())
            return initializer && ts.isStringLiteralLike(initializer)
              ? initializer.text
              : undefined
  }
  return undefined
}

/**
 * Lists the keys that the code compares with, and the files that do it.
 * @param repository - The root folder.
 * @returns For each key, as `K` or `⌘Enter`, the files relative to the repository.
 * @example readKeys('/repo').get('K') // => ['apps/web/src/hooks/useKeyboardNav.ts']
 */
export function readKeys(repository: string): Map<string, string[]> {
  const keys = new Map<string, string[]>()
  for (const folder of FOLDERS)
    for (const path of readdirSync(join(repository, folder), {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (!/\.tsx?$/.test(path) || /\.test\.|__tests__/.test(path)) continue
      const source = ts.createSourceFile(
        path,
        readFileSync(join(repository, folder, path), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      )
      const add = (node: ts.Node, comparison?: ts.Node): void => {
        const value = ts.isStringLiteralLike(node)
          ? node.text
          : textOfConstant(node)
        if (value === undefined) return
        const key = nameOfKey(value)
        // Errors have a `code` and the browser's storage has a `key`. Those are no keys of a keyboard.
        if (!/^([A-Z][a-z]\w*|\S| )$/.test(key)) return
        const pressed = comparison && needsCommand(comparison) ? `⌘${key}` : key
        // `(event.shiftKey ? redo : undo)()` in the same condition is a second key.
        const variants =
          comparison && hasShiftVariant(comparison)
            ? [pressed, `⇧${pressed}`]
            : [pressed]
        const file = join(folder, path)
        for (const each of variants) {
          const files = keys.get(each) ?? []
          if (!files.includes(file)) keys.set(each, [...files, file])
        }
      }
      const visit = (node: ts.Node): void => {
        if (
          ts.isBinaryExpression(node) &&
          isKeyOf(node.left) &&
          !isIgnored(node)
        )
          add(node.right, node)
        // `useSingleKey('?', openHelp)`
        if (
          ts.isCallExpression(node) &&
          node.expression.getText() === 'useSingleKey' &&
          node.arguments[0]
        )
          add(node.arguments[0])
        // `['j', 'k'].includes(event.key)`
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'includes' &&
          ts.isArrayLiteralExpression(node.expression.expression) &&
          node.arguments[0] &&
          isKeyOf(node.arguments[0])
        )
          for (const key of node.expression.expression.elements) add(key, node)
        // A table such as `{ ArrowUp: -1 }`, which the code looks the key up in. One with texts only names the keys.
        if (
          ts.isPropertyAssignment(node) &&
          /^(Arrow|Page)[A-Z]/.test(node.name.getText()) &&
          !ts.isStringLiteralLike(node.initializer)
        )
          add(ts.factory.createStringLiteral(node.name.getText()))
        if (ts.isSwitchStatement(node) && isKeyOf(node.expression))
          for (const clause of node.caseBlock.clauses)
            if (ts.isCaseClause(clause)) add(clause.expression)
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
  return keys
}
