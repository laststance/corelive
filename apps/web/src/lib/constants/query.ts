export const QUERY_STALE_TIME_MS = 60_000
export const QUERY_CACHE_RETENTION_MS = 604_800_000
export const PERSISTED_QUERY_MAX_AGE_MS = QUERY_CACHE_RETENTION_MS

/** Stable localStorage key used by the persisted query cache. */
export const PERSISTED_QUERY_STORAGE_KEY = 'REACT_QUERY_OFFLINE_CACHE'

/**
 * Clerk ID of the account that was deleted last in this browser. No tab may keep its queries any more,
 * also one that was still loading and heard nothing of the deletion. The account never comes back.
 */
export const DELETED_ACCOUNT_STORAGE_KEY = 'corelive-deleted-account'
