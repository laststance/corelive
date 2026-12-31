import { useQuery } from '@tanstack/react-query'

import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { orpc } from '@/lib/orpc/client-query'

import { withSourceKeys } from './lib/lineKey'

/** Loads both data sources for {@link SkillTreeView} and keeps their shared readiness contract in one place.
 * @returns Tree, unassigned pool, combined loading/error status, and a way to ask for both again.
 * @example useSkillTreeQueries()
 */
export function useSkillTreeQueries() {
  const isClerkQueryReady = useClerkQueryReady()
  const {
    data: tree,
    isLoading: treeLoading,
    isLoadingError: treeError,
    refetch: refetchTree,
  } = useQuery({
    ...orpc.skillTree.getMyTree.queryOptions(),
    select: withSourceKeys,
    enabled: isClerkQueryReady,
  })
  const {
    data: pool,
    isLoading: poolLoading,
    isLoadingError: poolError,
    refetch: refetchPool,
  } = useQuery({
    ...orpc.skillTree.getUnassignedPool.queryOptions(),
    enabled: isClerkQueryReady,
  })

  return {
    tree,
    pool,
    // A failed refresh keeps the loaded page, and with it the tasks checked for another try.
    isError: treeError || poolError,
    isLoading: treeLoading || poolLoading || !tree || !pool,
    refetch: async () => Promise.all([refetchTree(), refetchPool()]),
  }
}
