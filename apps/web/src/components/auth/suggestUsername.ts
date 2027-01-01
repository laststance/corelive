/** Shorter names are refused; see `checkSignUpField`. */
const SHORTEST = 4
const LONGEST = 64

/** Keeps what a username may have. */
const clean = (text: string): string =>
  text
    .replace(/[^\w-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, LONGEST)

/**
 * Makes a username out of an address, or another one out of a name that is taken.
 *
 * {@link SignUpForm} fills the field with it while nobody has typed a name of their own, and offers the other one
 * below a refused name. Only the server knows whether a name is free.
 * @param from - The address that is being typed, or the refused name.
 * @param which - `first` for a name from an address, `other` for one beside a refused name.
 * @returns A name that keeps the rules, or an empty text when nothing useful can be made.
 * @example suggestUsername('hana.k@example.com', 'first') // => 'hana_k'
 * @example suggestUsername('hana_k', 'other') // => 'hana_k2'
 */
export function suggestUsername(
  from: string,
  which: 'first' | 'other',
): string {
  const [name = '', domain = ''] = from.split('@')
  const own = clean(name.replace(/\+.*$/, ''))
  // "li" of li@example.com is too short, and "li_example" is still easy to remember.
  const [place = ''] = domain.split('.')
  const allowed =
    own !== '' && own.length < SHORTEST && /\.[a-z]{2,}$/i.test(domain)
      ? clean(`${own}_${place}`)
      : own
  // Digits alone are refused, and a name made of an address without letters says nothing.
  if (allowed.length < SHORTEST || !/[a-z]/i.test(allowed)) return ''
  if (which === 'first') return allowed
  const [, stem = allowed, number = '1'] =
    /^(.*?[a-z_-])(\d{1,2})$/i.exec(allowed) ?? []
  const next = String(Number(number) + 1)
  return `${stem.slice(0, LONGEST - next.length)}${next}`
}
