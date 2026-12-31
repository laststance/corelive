import {
  markPlainLineCompleted,
  parseCheckboxLine,
  setCheckboxStateAtLine,
} from './liveEditorUtils'

/** Recognizes composition on both React and native popup events, including Safari's 229 sentinel.
 * @example if (isEditorComposing(event)) return
 */
export function isEditorComposing(event: {
  nativeEvent?: { isComposing?: boolean }
  isComposing?: boolean
  keyCode?: number
}): boolean {
  return (
    event.nativeEvent?.isComposing === true ||
    event.isComposing === true ||
    event.keyCode === 229
  )
}

/** Describes the exact caret occurrence to keep without mutating writing or contacting a host.
 * Web and bundled controllers share this command interpretation; each host owns acknowledgement.
 * @example const intent = getKeepLineIntent('Write one thing', 3)
 */
export function getKeepLineIntent(text: string, caret: number) {
  const lineIndex = text.slice(0, caret).split('\n').length - 1
  const rawText = text.split('\n')[lineIndex]
  if (rawText === undefined) return null
  const checkbox = parseCheckboxLine(rawText, lineIndex)
  if (checkbox)
    return {
      kind: checkbox.checked ? ('checked' as const) : ('unchecked' as const),
      lineIndex,
      rawText,
      title: checkbox.title,
      completedText: checkbox.checked
        ? text
        : setCheckboxStateAtLine(text, lineIndex, true),
    }
  const plain = markPlainLineCompleted(text, lineIndex)
  return plain
    ? {
        kind: 'plain' as const,
        lineIndex,
        rawText,
        title: plain.title,
        completedText: plain.text,
      }
    : null
}
