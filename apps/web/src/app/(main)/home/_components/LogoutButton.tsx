'use client'

import { LogOut } from 'lucide-react'

import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useLogout } from '@/hooks/useLogout'

/**
 * "Log out" in the account menu of the sidebar.
 * @example <LogoutButton />
 */
export const LogoutButton = function LogoutButton() {
  const { logOut } = useLogout()

  return (
    <DropdownMenuItem onClick={() => void logOut()} className="cursor-pointer">
      <LogOut />
      <span>Log out</span>
    </DropdownMenuItem>
  )
}
