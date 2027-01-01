/** Keeps a title in the browser tab while its page or its step stands there. Next.js writes the title of the page
 * late, over ours, and the one of the next page a moment before ours goes away. A failed page and each step of the
 * sign-in call it.
 * @returns Gives the last title that was not ours back.
 * @example keepTitle('This page could not open | CoreLive')
 */
export function keepTitle(title: string): () => void {
  let other = document.title
  const write = (): void => {
    if (document.title === title) return
    other = document.title
    document.title = title
  }
  write()
  const observer = new MutationObserver(write)
  observer.observe(document.head, {
    childList: true,
    characterData: true,
    subtree: true,
  })
  return (): void => {
    write()
    observer.disconnect()
    document.title = other
  }
}
