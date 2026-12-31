import { useEffect, useEffectEvent } from 'react'

import { useSingleKeysOn } from '@/lib/singleKeys'

/** Where a letter is text and not a command. */
const TYPING_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/**
 * Runs an action when one key without a modifier is pressed, such as `/` for the search.
 *
 * It stays quiet in a field, during Japanese input, with a modifier, while a dialog or menu is open,
 * and when the person turned single keys off. The Dashboard search and {@link PageHelp} use it.
 * @param key - The `KeyboardEvent.key` to wait for.
 * @param onPress - The action.
 * @example useSingleKey('/', focusSearch)
 */
export function useSingleKey(key: string, onPress: () => void): void {
  const isOn = useSingleKeysOn()
  const press = useEffectEvent(onPress)

  useEffect(() => {
    if (!isOn) return undefined
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== key || event.defaultPrevented) return
      if (event.isComposing || event.keyCode === 229) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (
        event.target instanceof Element &&
        event.target.closest(TYPING_SELECTOR)
      )
        return
      // An open dialog or menu has the keyboard.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      event.preventDefault()
      press()
    }
    window.addEventListener('keydown', handleKeyDown)
    return (): void => window.removeEventListener('keydown', handleKeyDown)
  }, [isOn, key])
}
