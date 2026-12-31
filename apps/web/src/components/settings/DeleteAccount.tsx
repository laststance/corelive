'use client'

import { useClerk } from '@clerk/nextjs'
import { ORPCError } from '@orpc/client'
import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState, type FormEvent } from 'react'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useForgetQueries } from '@/hooks/useForgetQueries'
import { markAccountDeleted } from '@/lib/deletedAccountMark'
import { orpc } from '@/lib/orpc/client-query'
import { DELETE_ACCOUNT_CONFIRMATION } from '@/server/schemas/account'

import { forgetAccountInBrowser } from './forgetAccountInBrowser'
import { SettingsRow } from './SettingsRow'

/** Codes of an answer that says nothing about the request, only that the server failed. */
const SERVER_FAILURES: ReadonlySet<string> = new Set([
  'INTERNAL_SERVER_ERROR',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
])

/**
 * Says what is known after a deletion that did not answer as it should.
 * @param error - What the request failed with.
 * @example describeFailure(new TypeError('Failed to fetch'))
 */
function describeFailure(error: Error): string {
  if (error instanceof ORPCError && error.code === 'FORBIDDEN')
    return 'Nothing was deleted, because another account is signed in now. Reload the page.'
  // The answer to an earlier press was lost, and the sign-in ended with the account.
  if (error instanceof ORPCError && error.code === 'UNAUTHORIZED')
    return 'You are no longer signed in. If you cannot sign in again, your account is deleted.'
  // A server that ran out of time answers like this too, and may have deleted everything by then.
  if (error instanceof ORPCError && SERVER_FAILURES.has(error.code))
    return 'CoreLive had a problem, so your account may or may not be deleted. It is not your connection. Try again; a second time does no harm.'
  if (error instanceof ORPCError)
    return 'CoreLive refused this, so your account may or may not be deleted. Reload the page and try again.'
  return 'No answer came, so your account may or may not be deleted. Check your connection and try again.'
}

/**
 * Deletes the account after the person has typed the word, and leaves for the start page.
 *
 * {@link AccountSettings} renders it. The dialog stays open until everything is deleted, because the
 * second of two steps can fail, and then the same button has to be pressed again.
 * @param clerkId - Clerk ID of the account; the browser forgets what it keeps under it.
 * @param email - Address that the dialog names, so that nobody deletes the wrong one of two accounts.
 * @example <DeleteAccount clerkId={user.id} email="ada@example.com" />
 */
export function DeleteAccount({
  clerkId,
  email,
}: {
  clerkId: string
  email: string | undefined
}) {
  const { signOut } = useClerk()
  // The account that the open dialog names. The server refuses when another one is signed in by then.
  const [askedFor, setAskedFor] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const forgetQueries = useForgetQueries()
  const deletion = useMutation({
    ...orpc.account.delete.mutationOptions(),
    // Without a connection it fails at once. Waiting would delete the account at some later moment.
    networkMode: 'always',
  })
  const isSignInLeft = deletion.data?.isSignInDeleted === false
  const isDone = deletion.data?.isSignInDeleted === true
  // Until the start page is there, a second press would ask for an account that is gone.
  const isBusy = deletion.isPending || isDone
  const isConfirmed = typed.trim().toLowerCase() === DELETE_ACCOUNT_CONFIRMATION

  /** Deletes the account and goes to the start page when both steps are done. */
  const deleteAccount = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault()
    if (!isConfirmed || isBusy || askedFor === null) return
    const result = await deletion
      .mutateAsync({
        confirmation: DELETE_ACCOUNT_CONFIRMATION,
        expectedAccountId: askedFor,
      })
      .catch(() => null)
    if (!result) return
    // The data is gone now, also when the sign-in is left.
    // The kept lines go first, so that a full storage has room for the mark.
    forgetQueries()
    forgetAccountInBrowser(askedFor)
    markAccountDeleted(askedFor)
    // Once more, for what another tab wrote before it could see the mark.
    forgetQueries()
    if (!result.isSignInDeleted) return
    try {
      await signOut({ redirectUrl: '/' })
    } catch {
      // Clerk no longer knows the session that it should end. The start page needs none.
      window.location.assign('/')
    }
  }

  return (
    <SettingsRow
      title={<h3 className="settings-label">Delete account</h3>}
      description="Deletes everything that CoreLive Dashboard keeps of you. The notes and finished lines on your Macs stay there."
    >
      <AlertDialog
        open={askedFor !== null}
        onOpenChange={(willBeOpen) => {
          // Escape must not hide a deletion that is under way.
          if (isBusy) return
          setAskedFor(willBeOpen ? clerkId : null)
          if (willBeOpen) return
          setTyped('')
          deletion.reset()
        }}
      >
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" className="text-destructive">
            Delete account
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent
          // Without the word nothing can go wrong, so the field and not Cancel gets the focus.
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            inputRef.current?.focus()
          }}
        >
          <form onSubmit={deleteAccount} className="grid gap-4">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your account?</AlertDialogTitle>
              <AlertDialogDescription>
                This deletes the account{email ? ` ${email}` : ''} and the
                finished lines, categories and skills in it. The notes and
                finished lines on your Macs stay there. This cannot be undone.
                To keep a copy of your finished lines, press Cancel and Download
                as text first.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid gap-2">
              <label htmlFor={inputId} className="type-body">
                Type <strong>{DELETE_ACCOUNT_CONFIRMATION}</strong> to confirm.
              </label>
              <Input
                id={inputId}
                ref={inputRef}
                value={typed}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                readOnly={isBusy}
                onChange={(event) => setTyped(event.currentTarget.value)}
              />
            </div>
            <p role="alert" className="type-body text-destructive empty:hidden">
              {isSignInLeft &&
                'Your data is deleted. The sign-in could not be removed. Try again.'}
              {deletion.isError && describeFailure(deletion.error)}
            </p>
            <AlertDialogFooter>
              <AlertDialogCancel type="button" disabled={isBusy}>
                Cancel
              </AlertDialogCancel>
              <Button
                type="submit"
                variant="destructive"
                disabled={!isConfirmed || isBusy}
              >
                {isBusy ? 'Deleting…' : 'Delete account'}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsRow>
  )
}
