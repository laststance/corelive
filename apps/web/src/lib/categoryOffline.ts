/**
 * What a change of the categories rejects with while the browser is offline.
 *
 * `useCategoryMutations` throws it before anything is sent, and `categoryFormError` puts it into words.
 * @example if (error === CATEGORY_OFFLINE) return 'You are offline. Nothing was changed.'
 */
export const CATEGORY_OFFLINE = new Error('Offline')
