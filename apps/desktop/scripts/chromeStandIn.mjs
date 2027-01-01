/**
 * Stands in for the parts of Chrome that the window of the CoreLive extension uses, for pictures of it.
 *
 * It runs inside the page before the code of the extension: `site-pictures.mjs`, `store-pictures.mjs`
 * and `help/drawPicture.ts` give it to `addInitScript`. So it can use nothing from outside.
 * @param {{ page: { title: string, url: string }, category: string }} shown - The open page, and
 * the category beside General, which is chosen.
 * @returns {void}
 * @example await context.addInitScript(installChromeStandIn, { page, category: 'Reading' })
 */
export function installChromeStandIn({ page, category }) {
  const categories = [
    { id: '1', path: 'General', isDefault: true },
    { id: '2', path: category, isDefault: false },
  ]
  Object.defineProperty(window, 'chrome', {
    value: {
      tabs: { query: async () => [page] },
      runtime: {
        sendNativeMessage: async (_host, { type }) =>
          type === 'add'
            ? { ok: true, path: category }
            : { ok: true, categories },
      },
      storage: {
        local: {
          get: async () => ({ lastCategoryId: '2' }),
          set: async () => {},
        },
      },
    },
  })
}
