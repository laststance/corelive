import { auth } from '@clerk/nextjs/server'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { ExpView } from './ExpView'

export const metadata: Metadata = { title: 'EXP+' }

/**
 * Checks the sign-in for /exp and leaves everything else to the client.
 *
 * @returns {@link ExpView} for a person who is signed in. Everybody else goes to `/login`.
 */
async function ExpPage() {
  const { userId } = await auth()
  if (!userId) redirect('/login')

  return <ExpView />
}

export default ExpPage
