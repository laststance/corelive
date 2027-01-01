/**
 * Sends everything that the website asks of other hosts to the internet of the tests.
 *
 * {@link startWebsite} lets Node.js load this file before Next.js. The website itself has no word of it.
 *
 * @module reroute
 */
const send = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const { host, pathname, search } = new URL(request.url)
  return send(
    new Request(
      `${process.env.E2E_INTERNET}/${host}${pathname}${search}`,
      request,
    ),
  )
}

export {}
