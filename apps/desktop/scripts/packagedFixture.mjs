// @ts-check

/**
 * @fileoverview What `qa-mcp-package.mjs` gives to the code of a packaged app instead of a window and an account.
 *
 * That script only runs in a release, and it loads the packaged code without types. So everything that has to fit the
 * app stands here, where `pnpm typecheck` compares it with the source: a renamed call fails in the pull request, and
 * not on the day of the release.
 */

/** @typedef {typeof import('../electron/offline/OfflineEditorController').OfflineEditorController} ControllerClass */
/** @typedef {typeof import('../electron/mcp/editorActions').createEditorDispatcher} CreateEditorDispatcher */

/**
 * The workspace of this Mac without an account. It must never connect to one or send data.
 * @param {string} directory - Where the workspace is stored.
 * @param {string} workerScript - The packaged storage thread.
 * @returns {ConstructorParameters<ControllerClass>[0]}
 * @example new OfflineEditorController(deviceOnly(join(profile, 'offline'), workerScript))
 */
export const deviceOnly = (directory, workerScript) => ({
  directory,
  workerScript,
  legacyNotes: () => ({}),
  requestFlush: async () => true,
  onSnapshot: () => {},
  broker: {
    acquire: async () => ({ status: 'signed-out' }),
    reset: () => {},
    revoke: async () => 'skipped',
  },
  transport: () => {
    throw new Error('Unexpected account access')
  },
  endLocalSession: async () => {
    throw new Error('Unexpected account operation')
  },
  wasDeleted: async () => false,
})

/**
 * LiveEditor without a page: nobody types, so everything is saved.
 * @type {Parameters<CreateEditorDispatcher>[1]}
 */
export const nobodyTypes = {
  saveTyped: async () => ({ saved: true, openNoteId: null }),
}
