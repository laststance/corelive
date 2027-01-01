'use client'

import { useClerk, useUser } from '@clerk/nextjs'
import { LogOut } from 'lucide-react'
import Link from 'next/link'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useLogout } from '@/hooks/useLogout'

import { DeleteAccount } from './DeleteAccount'
import { LineExport } from './LineExport'
import { SettingsRow } from './SettingsRow'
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
      <div className="flex items-center gap-4 pb-5">
        <Avatar aria-hidden="true" className="size-10">
          <AvatarImage src={user?.imageUrl} alt="" />
          <AvatarFallback className="bg-primary text-sm text-primary-foreground">
            {name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="type-body font-medium wrap-anywhere">{name}</p>
          {email && email !== name ? (
            <p className="type-small wrap-anywhere text-muted-foreground">
              {email}
            </p>
          ) : null}
        </div>
      </div>
      <SettingsRow
        className="first:border-t first:pt-4"
        title={<h3 className="settings-label">Email address and password</h3>}
        description="Change them, and see the devices where you are signed in."
      >
        <Button
          type="button"
          variant="outline"
          onClick={() => openUserProfile()}
        >
          Manage account
        </Button>
      </SettingsRow>
      <SettingsRow
        title={<h3 className="settings-label">This browser</h3>}
        description="Ends the sign-in in this browser only. Your Mac stays connected."
      >
        <Button
          type="button"
          variant="outline"
          aria-disabled={isLoggingOut}
          onClick={() => void logOut()}
        >
          <LogOut aria-hidden="true" />
          {isLoggingOut ? 'Signing out…' : 'Sign out'}
        </Button>
      </SettingsRow>
      <LineExport />
      {user ? <DeleteAccount clerkId={user.id} email={email} /> : null}
      <p className="border-t pt-4 type-small text-muted-foreground">
        What this account keeps, and for how long:{' '}
        <Link
          href="/privacy"
          className="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
        >
          Privacy
        </Link>
      </p>
    </SettingsSection>
  )
}
