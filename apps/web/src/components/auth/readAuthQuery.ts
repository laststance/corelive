/** Finds the query with `redirect_url`. Clerk's link from one form to the other puts it behind the `#`.
 * @example readAuthQuery() // => '?redirect_url=%2Fskill-tree' for /sign-up#/?redirect_url=%2Fskill-tree
 */
export function readAuthQuery(): string {
  const { search, hash } = window.location
  if (new URLSearchParams(search).has('redirect_url')) return search
  const start = hash.indexOf('?')
  return start === -1 ? search : hash.slice(start)
}
