import { auth } from '@clerk/nextjs/server'

import { prefetchHomeBootstrap } from '@/server/prefetchHomeBootstrap'

import { AccountHydration } from './_components/AccountHydration'
import { DashboardContent } from './_components/DashboardContent'

/**
 * The Dashboard route at /home. Prefetches its critical data through one
 * `home.bootstrap` call. A successful prefetch serves matching client query
 * keys from the hydrated cache. A failed prefetch falls back to client requests.
 */
const DashboardPage = async function DashboardPage() {
  const [{ userId }, dehydratedHomeState] = await Promise.all([
    auth(),
    prefetchHomeBootstrap(),
  ])

  return (
    <AccountHydration accountId={userId} state={dehydratedHomeState}>
      <DashboardContent />
    </AccountHydration>
  )
}

export default DashboardPage
