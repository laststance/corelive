/** A server that needs longer is no help right now. */
const ANSWERS_WITHIN_MS = 5_000
/** A network needs some seconds until the website answers through it. */
const ASKS_SOON_AFTER_MS = 2_000
/** Later it is the website that is down, and that takes minutes. */
const ASKS_LATER_AFTER_MS = 15_000

/** Asks the website for a sign of life, without leaving the page.
 * @returns Whether an answer came, whatever it says.
 */
async function siteAnswers(): Promise<boolean> {
  try {
    await fetch('/robots.txt', {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.timeout(ANSWERS_WITHIN_MS),
    })
    return true
  } catch {
    return false
  }
}

/**
 * Asks the website until it answers, and then does something once.
 *
 * A new document without an answer would put the error page of the browser in the place of ours, and a browser that
 * sees a network knows nothing about the website behind it. So whoever wants to load a document asks first. It
 * imports nothing, because `global-error.tsx` uses it too.
 * @param onThere - Runs after the first answer.
 * @param onSilent - Runs once, after `patience` questions without an answer. The questions go on.
 * @param patience - How many questions follow each other fast. After a press one is enough to say what is true;
 * after the return of the network the first ones usually come too early.
 * @returns Stops the questions. Nothing runs after it, whatever is still on its way.
 * @example const stop = whenSiteAnswers(() => window.location.assign('/help/undo'))
 */
export function whenSiteAnswers(
  onThere: () => void,
  onSilent: () => void = () => undefined,
  patience = 5,
): () => void {
  let isStopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const ask = async (question: number): Promise<void> => {
    const isThere = await siteAnswers()
    if (isStopped) return
    if (isThere) {
      onThere()
      return
    }
    if (question === patience) onSilent()
    timer = setTimeout(
      () => void ask(question + 1),
      question < patience ? ASKS_SOON_AFTER_MS : ASKS_LATER_AFTER_MS,
    )
  }
  void ask(1)
  return (): void => {
    isStopped = true
    clearTimeout(timer)
  }
}
