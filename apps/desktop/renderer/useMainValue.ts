import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { useState } from 'react'

/** Reads a value that main owns, and follows what main sends when it changes.
 *
 * {@link useAppPlace} and {@link UpdateLine} use it.
 * @returns The value, or null until main has answered. Without an answer it stays null, and writing goes on.
 * @example const update = useMainValue(window.liveEditorAPI.update)
 */
export function useMainValue<Value>(api: {
  read: () => Promise<Value | null>
  onChanged: (listener: (value: Value | null) => void) => () => void
}): Value | null {
  const [value, setValue] = useState<Value | null>(null)
  useCycleEffect(() => {
    // False after a change, which is newer than the answer, and after the end.
    let isWaiting = true
    const stop = api.onChanged((next) => {
      isWaiting = false
      setValue(next)
    })
    void api
      .read()
      .then((answer) => isWaiting && setValue(answer))
      .catch(() => undefined)
    return (): void => {
      isWaiting = false
      stop()
    }
  }, [api])
  return value
}
