export const QUERY_STALE_TIME_MS = 60_000
export const QUERY_CACHE_RETENTION_MS = 604_800_000
export const PERSISTED_QUERY_MAX_AGE_MS = QUERY_CACHE_RETENTION_MS

/** Stable localStorage key used by the persisted query cache. */
export const PERSISTED_QUERY_STORAGE_KEY = 'REACT_QUERY_OFFLINE_CACHE'

/**
 * Names the browser's mark of a deleted account. No tab may keep or show its queries any more, also one
 * that was still loading and heard nothing of the deletion. The mark stays, as the account never comes back.
 * @param clerkId - Clerk ID of the account.
 * @example storage.getItem(deletedAccountKey('user_123')) !== null // => it was deleted in this browser
 */
export function deletedAccountKey(clerkId: string): string {
  return `corelive-deleted-account.${clerkId}`
}
