/**
 * Gathers every text that the app can show, for the messages that the help quotes.
 *
 * @module readTexts
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import ts from '@typescript/typescript6'

/** Folders whose texts a person can meet in CoreLive. */
const FOLDERS = [
  'apps/desktop/chrome-extension',
  'apps/desktop/electron',
  'apps/desktop/renderer',
  'apps/web/src/app/(account)/(main)',
  'apps/web/src/components',
  'apps/web/src/hooks',
  'packages/desktop-contract/src',
  'packages/live-editor/src/ui',
]

/** Characters that JSX needs in another spelling. */
const ENTITIES: Readonly<Record<string, string>> = {
  '&apos;': "'",
  '&quot;': '"',
  '&gt;': '>',
  '&lt;': '<',
  '&amp;': '&',
}

const readable = (text: string): string =>
  text
    .replace(/&(?:apos|quot|gt|lt|amp);/g, (entity) => ENTITIES[entity]!)
    .replace(/\s+/g, ' ')

/**
 * Reads the texts of the app from its source.
 * @param repository - The root folder.
 * @returns All texts, one in each line, with single spaces.
 * @example readTexts('/repo').includes('Saved on this Mac') // => true
 */
export function readTexts(repository: string): string {
  const texts: string[] = []
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isJsxText(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    )
      texts.push(readable(node.text))
    ts.forEachChild(node, visit)
  }
  for (const folder of FOLDERS)
    for (const file of readdirSync(join(repository, folder), {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (/\.test\.|__tests__/.test(file)) continue
      const path = join(repository, folder, file)
      if (file.endsWith('.html'))
        texts.push(
          readable(readFileSync(path, 'utf8').replace(/<[^>]*>/g, '\n')),
        )
      else if (/\.tsx?$/.test(file))
        visit(
          ts.createSourceFile(
            path,
            readFileSync(path, 'utf8'),
            ts.ScriptTarget.Latest,
            false,
            file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
          ),
        )
    }
  return texts.join('\n')
}
