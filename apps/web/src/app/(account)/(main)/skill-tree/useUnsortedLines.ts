import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { orpc } from '@/lib/orpc/client-query'
import { SORT_LINES_MAX } from '@/server/schemas/skillTree'

import type { TodoId, TodoText } from './lib/domain-types'
import { toLineKey } from './lib/lineKey'
import type { useSkillTreeQueries } from './useSkillTreeQueries'

/** Something finished that no skill holds: a line from the Mac or a task of the old web list. */
export interface UnsortedItem {
  /** One number for both kinds; see {@link toLineKey}. */
  id: TodoId
  text: TodoText
  /** Known for lines only. */
  completedAt?: Date
  category?: string
}

/**
 * Loads the finished lines from the Mac that no skill holds, newest first.
 *
 * There can be thousands, so they come in pages and the server searches them. {@link useLineSearch}
 * calls it once without a search, for the number, and once with the text of the search field.
 * @param search - Text that every line must have; an empty one asks for all.
 * @param isEnabled - Whether to ask at all.
 * @example const { items, total } = useUnsortedLines('')
 */
function useUnsortedLines(search: string, isEnabled = true) {
  const isClerkQueryReady = useClerkQueryReady()
  const query = useInfiniteQuery({
    ...orpc.skillTree.listUnsortedLines.infiniteOptions({
      input: (cursor: { completedAt: string; id: number } | undefined) => ({
        pageSize: SORT_LINES_MAX,
        ...(cursor ? { cursor } : {}),
        ...(search ? { search } : {}),
      }),
      initialPageParam: undefined,
      getNextPageParam: ({ nextCursor }) => nextCursor ?? undefined,
    }),
    enabled: isClerkQueryReady && isEnabled,
    placeholderData: keepPreviousData,
  })
  const items = useMemo<UnsortedItem[]>(
    () =>
      query.data?.pages.flatMap(({ lines }) =>
        lines.map(({ id, title, completedAt, category }) => ({
          id: toLineKey(id),
          text: title,
          completedAt,
          category,
        })),
      ) ?? [],
    [query.data],
  )

  return {
    items,
    total: query.data?.pages[0]?.total ?? 0,
    isLoading: query.isPending,
    // Without a connection the first answer never comes, and an empty list would say "nothing to sort".
    isError: query.isLoadingError || (query.isPending && query.isPaused),
    error: query.error,
    isFetching: query.isFetching,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    hasMoreFailed: query.isFetchNextPageError,
    loadMore: query.fetchNextPage,
    refetch: query.refetch,
  }
}

/** How far the lines without a skill are loaded, for the list that shows them. */
export interface LineSearch {
  /** Whether the server is looking for more lines with the text of the search. */
  isSearching: boolean
  hasSearchFailed: boolean
  onRetrySearch: () => void
  /** Loads more lines, when there are more. */
  onLoadMore?: () => void
  isLoadingMore: boolean
  hasMoreFailed: boolean
  /** Lines that are not loaded yet. */
  moreCount: number
}

/**
 * Gathers everything that no skill holds: lines from the Mac, and tasks of the old web list.
 *
 * {@link SkillTreeView} calls it once. The server is asked for a text only while lines are missing here;
 * otherwise the page finds them itself.
 * @param searchText - Text of the search field.
 * @param queries - The tree, which is the truth about what has a skill, and the old tasks.
 * @returns All lines, the entries of the list, and how far they are loaded.
 * @example const { lines, items, search } = useLineSearch('milk', queries)
 */
export function useLineSearch(
  searchText: string,
  { tree, pool }: Pick<ReturnType<typeof useSkillTreeQueries>, 'tree' | 'pool'>,
) {
  const lines = useUnsortedLines('')
  const asksServer = searchText !== '' && lines.hasMore
  const foundLines = useUnsortedLines(searchText, asksServer)
  const shownLines = asksServer ? foundLines : lines
  // A list can be a moment older than the tree.
  const sortedKeys = new Set(
    tree?.nodes.flatMap(({ assignments }) =>
      assignments.map(({ todoId }) => todoId),
    ),
  )
  const items = [
    ...new Map(
      [
        ...lines.items,
        ...(asksServer ? foundLines.items : []),
        ...(pool ?? []),
      ].map((item) => [item.id, item]),
    ).values(),
  ].filter(({ id }) => !sortedKeys.has(id))

  const search: LineSearch = {
    isSearching: asksServer && foundLines.isFetching,
    hasSearchFailed: asksServer && foundLines.isError,
    onRetrySearch: () => void foundLines.refetch(),
    onLoadMore: shownLines.hasMore
      ? () => void shownLines.loadMore()
      : undefined,
    isLoadingMore: lines.isLoadingMore || foundLines.isLoadingMore,
    hasMoreFailed: shownLines.hasMoreFailed,
    moreCount: shownLines.total - shownLines.items.length,
  }
  return { lines, items, search }
}
