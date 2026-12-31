/** The signs that a Mac writes for its keys, with the names that stand on the keyboard. */
const SIGN_NAMES = [
  ['⌘', 'Command'],
  ['⌥', 'Option'],
  ['⇧', 'Shift'],
  ['⌃', 'Control'],
] as const

/**
 * Says what the signs for keys mean, for people who do not know them.
 *
 * Articles show it below the answer with the signs they use. The page of keys shows all four.
 * @param text - All texts of the page; only signs in it are explained. Without it, all are.
 * @example <SignNames text="Press [[⌥ Space]]." /> // ⌥ is the Option key.
 */
export function SignNames({ text }: { text?: string }) {
  const used = SIGN_NAMES.filter(([sign]) => text?.includes(sign) ?? true)
  if (used.length === 0) return null
  return (
    <p className="type-small mt-3 flex flex-wrap gap-x-4 text-muted-foreground">
      {used.map(([sign, name]) => (
        <span key={sign}>
          {sign} is the {name} key.
        </span>
      ))}
    </p>
  )
}
