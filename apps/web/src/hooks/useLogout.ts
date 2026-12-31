import { useClerk } from '@clerk/nextjs'
import { useState } from 'react'
import { toast } from 'sonner'

import { log } from '@/lib/logger'

import { useForgetQueries } from './useForgetQueries'

/**
 * Ends the session, in the browser and in an old desktop window that shows the Dashboard.
 * The account menu and the Settings page call it.
 * @returns The action, which says so when it could not, and whether it is under way.
 * @example const { isLoggingOut, logOut } = useLogout()
 */
export function useLogout(): {
  isLoggingOut: boolean
  logOut: () => Promise<void>
} {
  const { signOut } = useClerk()
  const forgetQueries = useForgetQueries()
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const logOut = async (): Promise<void> => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      // Upgraded native clients lock only after their current writing is safely stored.
      const auth = window.electronAPI?.auth
      if (
        typeof auth?.sessionUnavailable === 'function' &&
        !(await auth.logout())
      ) {
        toast.error(
          'You are still signed in. CoreLive could not save your writing first. Try again.',
        )
        return
      }
      await signOut()
      forgetQueries()
    } catch (error) {
      log.error('Logout failed:', error)
      toast.error(
        'You are still signed in. Logging out did not work. Try again.',
      )
    } finally {
      setIsLoggingOut(false)
    }
  }

  return { isLoggingOut, logOut }
}
