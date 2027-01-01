import { z } from 'zod'

import type { AuthFlow } from './authFlow'

const TypedNamesSchema = z.object({
  emailAddress: z.string().optional(),
  username: z.string().optional(),
})
/** What somebody typed to say who they are. A password is never part of it. */
export type TypedNames = z.infer<typeof TypedNamesSchema>
const KeptNamesSchema = z.object({
  names: TypedNamesSchema,
  until: z.number(),
})
type KeptNames = z.infer<typeof KeptNamesSchema>

/** Where the names wait while this page loads again. The page empties it as soon as it is back. */
const RELOAD_KEY = 'corelive.typed-names'
/** Longer than the change from one form to the other takes. */
const HANDED_OVER_FOR_MS = 5_000
/** Longer than a page takes on a slow connection. After that it may be somebody else. */
const KEPT_FOR_MS = 60_000

const NOTHING: KeptNames = { names: {}, until: 0 }

/**
 * What the link from one form to the other takes along. The next form empties it at once, and so do
 * typing and a few seconds, because the link can also be opened in another tab or not at all. A name
 * must never wait here for the next person at a shared computer.
 */
let handedOver = NOTHING
/** What stood in each form when somebody left it by its link, for the way back. Typing in the other form ends it. */
let leftBehind: Partial<Record<AuthFlow, KeptNames>> = {}

/** Reads the address or the username that is typed right now.
 * @example readTypedNames(form) // => { emailAddress: 'hana@example.com' }
 */
function readTypedNames(form: HTMLElement | null): TypedNames {
  const read = (name: string): string =>
    form?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value ?? ''
  // The sign-in form has one field for both.
  const either = read('identifier')
  const names = {
    emailAddress: read('emailAddress') || (either.includes('@') ? either : ''),
    username: read('username') || (either.includes('@') ? '' : either),
  }
  return Object.fromEntries(Object.entries(names).filter(([, name]) => name))
}

/** Takes the typed names along to the other form. The link between the two forms calls it.
 * @example <Link href="/sign-up" onClick={() => handOverNames('sign-in', formRef.current)}>Create account</Link>
 */
export function handOverNames(flow: AuthFlow, form: HTMLElement | null): void {
  const names = readTypedNames(form)
  handedOver = { names, until: Date.now() + HANDED_OVER_FOR_MS }
  leftBehind[flow] = { names, until: Date.now() + KEPT_FOR_MS }
}

/** Forgets every name that waits. Typing into a form calls it, because that can be another person. */
export function forgetNames(): void {
  handedOver = NOTHING
  leftBehind = {}
}

/** Loads the page again, and keeps the typed names for it.
 * @example <Button onClick={() => reloadWithNames(formRef.current)}>Reload the page</Button>
 */
export function reloadWithNames(form: HTMLElement | null): void {
  try {
    window.sessionStorage.setItem(
      RELOAD_KEY,
      JSON.stringify({
        names: readTypedNames(form),
        until: Date.now() + KEPT_FOR_MS,
      }),
    )
  } catch {
    // Without storage the names have to be typed again.
  }
  window.location.reload()
}

/** Takes the names that {@link reloadWithNames} has kept, so that they wait for nobody else. */
function takeReloadedNames(): KeptNames {
  try {
    const kept: unknown = JSON.parse(
      window.sessionStorage.getItem(RELOAD_KEY) ?? 'null',
    )
    window.sessionStorage.removeItem(RELOAD_KEY)
    return KeptNamesSchema.parse(kept)
  } catch {
    return NOTHING
  }
}

/**
 * Gives a form the names that somebody typed a moment ago, and forgets them.
 *
 * They come from the other form, from this one before a look at the other, or from this page before it was
 * loaded again. Each name is given once, so that it waits for nobody else at a shared computer.
 * @returns An empty object when nothing waits, or when it waited too long.
 * @example takeNames('sign-up') // => { emailAddress: 'hana@example.com' }
 */
export function takeNames(flow: AuthFlow): TypedNames {
  const now = Date.now()
  const waiting = [takeReloadedNames(), handedOver, leftBehind[flow] ?? NOTHING]
  handedOver = NOTHING
  delete leftBehind[flow]
  return Object.assign(
    {},
    ...waiting.filter(({ until }) => now < until).map(({ names }) => names),
  )
}
