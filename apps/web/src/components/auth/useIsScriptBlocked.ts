import { useState } from 'react'

import { useInitialEffect } from '@/hooks/use-initial-effect'

/**
 * Tells whether the browser has refused the script of Clerk, for example because of a blocker.
 *
 * The browser reports it at once, and Clerk itself only after ten seconds. {@link ServiceTrouble} says it, and
 * {@link useAsk} answers a press with it.
 * @example const isBlocked = useIsScriptBlocked()
 */
export function useIsScriptBlocked(): boolean {
  const [isBlocked, setIsBlocked] = useState(false)
  useInitialEffect(() => {
    const report = ({ target }: Event): void => {
      if (target instanceof HTMLScriptElement && /clerk/i.test(target.src))
        setIsBlocked(true)
    }
    window.addEventListener('error', report, true)
    return (): void => window.removeEventListener('error', report, true)
  })
  return isBlocked
}
