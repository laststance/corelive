'use client'

import { useClerk, useUser } from '@clerk/nextjs'
import { LogOut } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useLogout } from '@/hooks/useLogout'

import { DeleteAccount } from './DeleteAccount'
import { LineExport } from './LineExport'
import { SettingsSection } from './SettingsSection'

/**
 * Shows which account is signed in, opens its details, and logs out.
 *
 * Clerk's own dialog changes the address, the password and the devices. Deleting is our own button,
 * because Clerk knows nothing of the finished lines.
 * The Settings page renders it.
 * @example <AccountSettings />
 */
export function AccountSettings() {
  const { user } = useUser()
  const { openUserProfile } = useClerk()
  const { isLoggingOut, logOut } = useLogout()
  const email = user?.emailAddresses?.[0]?.emailAddress
  const name = user?.firstName || email || 'Your account'

  return (
    <SettingsSection
      id="account"
      title="Account"
      description="Your finished lines and categories belong to this account. Your notes and files are only on your Mac."
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-4">
        <Avatar aria-hidden="true" className="size-10">
          <AvatarImage src={user?.imageUrl} alt="" />
          <AvatarFallback className="bg-primary text-sm text-primary-foreground">
            {name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 basis-40">
          <p className="type-body wrap-anywhere font-medium">{name}</p>
          {email && email !== name ? (
            <p className="type-small wrap-anywhere text-muted-foreground">
              {email}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => openUserProfile()}
          >
            Manage account
          </Button>
          <Button
            type="button"
            variant="outline"
            aria-disabled={isLoggingOut}
            onClick={() => void logOut()}
          >
            <LogOut aria-hidden="true" />
            {isLoggingOut ? 'Logging out…' : 'Log out'}
          </Button>
        </div>
      </div>
      <p className="type-small mt-3 text-muted-foreground">
        Manage account opens your email address, your password, and the devices
        where you are signed in.
      </p>
      <LineExport />
      {user ? <DeleteAccount clerkId={user.id} email={email} /> : null}
    </SettingsSection>
  )
}
