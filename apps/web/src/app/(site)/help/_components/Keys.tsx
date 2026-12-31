import { Fragment } from 'react'

import { Key } from '../../_components/Key'

/** The word that is printed on the keys whose sign a text uses. */
const PRINTED: Readonly<Record<string, string>> = {
  '⌘': 'command',
  '⌥': 'option',
  '⇧': 'shift',
  '⌃': 'control',
}

/** The help writes the names of the menus, and the keyboard of a Mac has other words on it. */
const WORDS: Readonly<Record<string, string>> = {
  End: 'end',
  Enter: 'return',
  Home: 'home',
  Space: 'space',
}

/** Signs that look like the end of a sentence when they stand alone in a box. */
const SMALL_SIGNS: Readonly<Record<string, string>> = { ',': 'comma' }

/**
 * Keys that are pressed together, each as the keyboard shows it.
 *
 * Texts and rows of the help use it.
 * @param children - The keys as a Mac writes them in a menu.
 * @example <Keys>⌘ Enter</Keys> // [⌘ command] [return]
 */
export function Keys({ children }: { children: string }) {
  const [, signs = '', rest = ''] = /^([⌘⌥⇧⌃]*)\s*(.*)$/u.exec(children) ?? []
  const caps = [
    ...[...signs].map((sign) => ({ sign, word: PRINTED[sign] })),
    ...(rest
      ? [
          {
            sign: SMALL_SIGNS[rest] ? rest : undefined,
            word: SMALL_SIGNS[rest] ?? WORDS[rest] ?? rest,
          },
        ]
      : []),
  ]
  return (
    <span className="whitespace-nowrap">
      {caps.map(({ sign, word }, index) => (
        <Fragment key={word}>
          {index > 0 && ' '}
          <Key sign={sign}>{word}</Key>
        </Fragment>
      ))}
    </span>
  )
}
