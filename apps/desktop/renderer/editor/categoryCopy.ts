/**
 * Inline copy for local category refusals.
 *
 * A refused category command is a state of the form, never the storage failure
 * "Could not save writing on this Mac", so the picker shows these strings under the field.
 *
 * @module categoryCopy
 */

/** Result of one category command as the picker sees it. */
export type CategoryCommandOutcome =
  // `isUnread`: saved, but the window still shows the state before it.
  { ok: true; isUnread?: true } | { ok: false; reason: string; detail?: string }

/** Description shown instead of the hidden rename/move/delete actions of the default category. */
export const DEFAULT_CATEGORY_DESCRIPTION =
  'General is your default category. Its name and place stay as they are.'

/**
 * Says that a name is taken. The form of the website has the same words.
 *
 * @param name - The category that has the name, as it is written there.
 * @param parentId - Where it stands; null is the top level.
 * @example nameTakenCopy('General', null) // => 'There is a category called General at the top level already.'
 */
export const nameTakenCopy = (name: string, parentId: string | null): string =>
  parentId === null
    ? `There is a category called ${name} at the top level already.`
    : `There is a category called ${name} in there already.`

/**
 * Maps a refusal to its inline message.
 *
 * @param reason - The stable refusal reason from main.
 * @param name - The name the user typed, for the duplicate message.
 * @param detail - Extra input, e.g. the name of a child that would meet its own name at the top level after a delete.
 * @returns The exact inline copy.
 * @example
 * ```ts
 * categoryRefusalCopy('name-taken-local', 'Work') // 'There is a category called Work in the same place already.'
 * ```
 */
export function categoryRefusalCopy(
  reason: string,
  name: string,
  detail?: string,
): string {
  switch (reason) {
    case 'name-taken-local':
      return detail
        ? nameTakenCopy(detail, null)
        : `There is a category called ${name} in the same place already.`
    case 'invalid-parent':
      return "A category inside another can't hold its own categories."
    case 'invalid-name':
      return 'Use 1–30 characters.'
    case 'default-locked':
      return DEFAULT_CATEGORY_DESCRIPTION
    default:
      return 'That change could not be applied. Please try again.'
  }
}
