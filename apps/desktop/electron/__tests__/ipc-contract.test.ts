/**
 * @fileoverview IPC contract tests.
 *
 * Guarantees that the IPC contract stays internally consistent across three
 * surfaces: type contract (`packages/desktop-contract/src/ipc.ts`), runtime schema (`ipc-schemas.ts`),
 * and the typed wrappers. If any of the three drifts, a test here fails —
 * so migrations cannot sneak past with a half-wired channel.
 *
 * Triggered when: `pnpm test:electron` (Vitest).
 * Depends on: `electron/ipc/ipc-schemas.ts`, `packages/desktop-contract/src/ipc.ts`.
 *
 * @example
 *   pnpm test:electron -- ipc-contract
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import type { IPCChannel } from '@corelive/desktop-contract/ipc'
import { build, type Rolldown } from 'vite'
import { describe, expect, test } from 'vitest'
import { ZodError } from 'zod'

import { IPC_ARG_SCHEMAS } from '../ipc/ipc-schemas'
import { parseMcpCall } from '../mcp/tools'

const electronDirectory = join(import.meta.dirname, '..')

/** Bundles the preload of one window, as the build does. Minified, it has no comments that could name a channel.
 * @example await bundlePreload('preload-settings.ts')
 */
async function bundlePreload(file: string): Promise<string> {
  const [bundle] = (await build({
    configFile: false,
    envDir: false,
    logLevel: 'error',
    root: electronDirectory,
    build: {
      write: false,
      lib: { entry: file, formats: ['cjs'] },
      minify: true,
      rollupOptions: { external: ['electron'] },
    },
  })) as Rolldown.RolldownOutput[]
  return bundle!.output[0].code
}

describe('IPC contract', () => {
  // Value: protects=a contract without dead entries, which no other tool sees because a channel is a string; fails_when=the main process answers a channel that no preload calls; no_claim=that a button in the window uses it.
  test('every channel can be called by a window', async () => {
    // Arrange
    const preloads = readdirSync(electronDirectory).filter((file) =>
      /^preload-.*\.ts$/.test(file),
    )
    expect(preloads).toContain('preload-settings.ts')

    // Act
    const code = (await Promise.all(preloads.map(bundlePreload))).join('\n')
    const uncalled = Object.keys(IPC_ARG_SCHEMAS).filter(
      // A name before a colon is the key of a table, and no call.
      (channel) => !new RegExp(`["'\`]${channel}["'\`](?!:)`).test(code),
    )

    // Assert
    expect(uncalled).toEqual([])
  })

  describe('IPC_ARG_SCHEMAS exhaustiveness', () => {
    /**
     * Compile-time proof that every `IPCChannel` key exists in
     * `IPC_ARG_SCHEMAS`. The `Record<IPCChannel, ...>` type on
     * `IPC_ARG_SCHEMAS` makes this impossible to violate without a type error,
     * so this test only needs to *exist* to document the invariant and survive
     * a future refactor that accidentally loosens the type.
     */
    test('does not register the removed LiveEditor window toggle channel', () => {
      // Arrange: the Settings button was the only caller of this channel.
      const channels = Object.keys(IPC_ARG_SCHEMAS)

      // Act / Assert: bringing the channel back would reopen that button's IPC.
      expect(channels).not.toContain('live-editor-window-toggle')
    })

    test('registers a schema for every channel in IPCChannels', () => {
      const channels = Object.keys(IPC_ARG_SCHEMAS) as IPCChannel[]
      expect(channels.length).toBeGreaterThan(0)
      for (const channel of channels) {
        expect(IPC_ARG_SCHEMAS[channel]).toBeDefined()
      }
    })
  })

  describe('Schema shape sanity', () => {
    test('each schema parses an empty array for void-arg channels', () => {
      const voidChannels: IPCChannel[] = [
        'app-version',
        'auth-get-user',
        'auth-logout',
        'auth-is-authenticated',
      ]
      for (const channel of voidChannels) {
        const schema = IPC_ARG_SCHEMAS[channel]
        expect(() => schema.parse([])).not.toThrow()
      }
    })

    test('rejects invalid arguments for typed channels', () => {
      const authSetUser = IPC_ARG_SCHEMAS['auth-set-user']
      // Missing required `clerkId`
      expect(() => authSetUser.parse([{}])).toThrow(ZodError)
      // Wrong tuple length
      expect(() => authSetUser.parse([])).toThrow(ZodError)
      // Valid payload (additional fields pass through)
      expect(() =>
        authSetUser.parse([
          {
            clerkId: 'user_abc',
            emailAddresses: ['test@example.com'],
            firstName: 'Test',
            imageUrl: 'https://example.com/a.png', // passthrough extra
          },
        ]),
      ).not.toThrow()
    })

    test('keeps LiveEditor note text behind the dedicated IPC channel', () => {
      // Arrange
      const configGet = IPC_ARG_SCHEMAS['config-get']

      // Act + Assert: metadata and the redacted section root remain readable.
      expect(() => configGet.parse(['liveEditor'])).not.toThrow()
      expect(() => configGet.parse(['liveEditor.opacity'])).not.toThrow()
      // Direct, nested, and unknown LiveEditor paths cannot bypass the allowlist.
      expect(() => configGet.parse(['liveEditor.notes'])).toThrow(ZodError)
      expect(() => configGet.parse(['liveEditor.notes.1'])).toThrow(ZodError)
      expect(() => configGet.parse(['liveEditor.futureSecret'])).toThrow(
        ZodError,
      )
    })

    test('requires boolean for settings toggles', () => {
      const setHide = IPC_ARG_SCHEMAS['settings:setHideAppIcon']
      expect(() => setHide.parse([true])).not.toThrow()
      expect(() => setHide.parse(['not a boolean'])).toThrow(ZodError)
      expect(() => setHide.parse([])).toThrow(ZodError)
    })

    test('takes no arguments for settings:resetPopoverSize', () => {
      // Arrange
      const resetPopoverSize = IPC_ARG_SCHEMAS['settings:resetPopoverSize']

      // Act + Assert: reset is a void call — an empty tuple must pass.
      expect(() => resetPopoverSize.parse([])).not.toThrow()
      // Any argument is rejected; the renderer has nothing meaningful to send.
      expect(() => resetPopoverSize.parse([true])).toThrow(ZodError)
      expect(() => resetPopoverSize.parse([360])).toThrow(ZodError)
    })

    test('requires boolean for LiveEditor desktop tracking', () => {
      const setVisibleOnAllWorkspaces =
        IPC_ARG_SCHEMAS['live-editor-set-visible-on-all-workspaces']
      expect(() => setVisibleOnAllWorkspaces.parse([true])).not.toThrow()
      expect(() => setVisibleOnAllWorkspaces.parse([false])).not.toThrow()
      expect(() => setVisibleOnAllWorkspaces.parse(['true'])).toThrow(ZodError)
      expect(() => setVisibleOnAllWorkspaces.parse([])).toThrow(ZodError)
    })

    test('requires boolean for live-editor-window-set-always-on-top', () => {
      const setAlwaysOnTop =
        IPC_ARG_SCHEMAS['live-editor-window-set-always-on-top']
      expect(() => setAlwaysOnTop.parse([true])).not.toThrow()
      expect(() => setAlwaysOnTop.parse([false])).not.toThrow()
      expect(() => setAlwaysOnTop.parse(['true'])).toThrow(ZodError)
      expect(() => setAlwaysOnTop.parse([])).toThrow(ZodError)
    })

    test('requires boolean for live-editor-window-set-hide-on-app-switch', () => {
      // Arrange
      const setHideOnAppSwitch =
        IPC_ARG_SCHEMAS['live-editor-window-set-hide-on-app-switch']

      // Act / Assert
      expect(() => setHideOnAppSwitch.parse([true])).not.toThrow()
      expect(() => setHideOnAppSwitch.parse(['true'])).toThrow(ZodError)
      expect(() => setHideOnAppSwitch.parse([])).toThrow(ZodError)
    })

    test('accepts optional second arg for oauth-cancel', () => {
      const oauthCancel = IPC_ARG_SCHEMAS['oauth-cancel']
      expect(() => oauthCancel.parse([])).not.toThrow()
      expect(() => oauthCancel.parse([null])).not.toThrow()
      expect(() => oauthCancel.parse(['state-id'])).not.toThrow()
      // Wrong type for state
      expect(() => oauthCancel.parse([123])).toThrow(ZodError)
    })

    test('accepts empty tuple for config-open', () => {
      const openConfig = IPC_ARG_SCHEMAS['config-open']
      expect(() => openConfig.parse([])).not.toThrow()
      expect(() => openConfig.parse([null])).toThrow(ZodError)
    })

    /**
     * LiveEditor window channels — locks down the contract used by
     * `preload-offline-editor.ts` and the main-window Settings bridge.
     */
    test('clamps and validates live-editor-window-set-opacity', () => {
      const setOpacity = IPC_ARG_SCHEMAS['live-editor-window-set-opacity']
      expect(() => setOpacity.parse([0.85])).not.toThrow()
      expect(() => setOpacity.parse([0])).not.toThrow()
      expect(() => setOpacity.parse([1])).not.toThrow()
      // Out of range — schema bounds [0, 1]
      expect(() => setOpacity.parse([1.5])).toThrow(ZodError)
      expect(() => setOpacity.parse([-0.1])).toThrow(ZodError)
      expect(() => setOpacity.parse(['0.5'])).toThrow(ZodError)
    })

    test.each([
      ['record_completed_task', { title: 'Finished work' }],
      [
        'correct_completion_time',
        { completionId: '70000000-0000-4000-8000-000000000001' },
      ],
    ] as const)(
      '%s refuses completion times outside the stored UTC range',
      (name, args) => {
        // Arrange
        const beforeEpoch = '1970-01-01T00:30:00+01:00'
        const afterLastYear = '9999-12-31T23:59:59-01:00'

        // Act
        const parse = (completedAt: string) =>
          parseMcpCall(name, { ...args, completedAt })

        // Assert
        expect(() => parse(beforeEpoch)).toThrow(
          expect.objectContaining({
            code: 'invalid-input',
            effect: 'none',
            detail: { fields: ['completedAt'] },
          }),
        )
        expect(() => parse(afterLastYear)).toThrow(
          expect.objectContaining({ code: 'invalid-input' }),
        )
        expect(parse('1970-01-01T00:00:00.000Z').args).toMatchObject({
          completedAt: '1970-01-01T00:00:00.000Z',
        })
        expect(parse('9999-12-31T23:59:59.999Z').args).toMatchObject({
          completedAt: '9999-12-31T23:59:59.999Z',
        })
      },
    )

    test.each([
      [
        'primary',
        'live-editor-config-set-shortcut',
        { slot: 'primary', accelerator: '' },
      ],
      [
        'secondary',
        'live-editor-config-set-shortcut-secondary',
        { slot: 'secondary', accelerator: '' },
      ],
    ] as const)(
      'both IPC and MCP can clear the %s shortcut and reject overlong accelerators',
      (slot, channel, expected) => {
        // Arrange
        const setShortcut = IPC_ARG_SCHEMAS[channel]
        const invalid = 'x'.repeat(65)

        // Act + Assert
        expect(setShortcut.parse([''])).toEqual([''])
        expect(
          parseMcpCall('set_editor_shortcut', { slot, accelerator: '' }).args,
        ).toEqual(expected)
        expect(() =>
          setShortcut.parse(['CommandOrControl+Shift+B']),
        ).not.toThrow()
        expect(() => setShortcut.parse([invalid])).toThrow(ZodError)
        expect(() => setShortcut.parse([null])).toThrow(ZodError)
        expect(() =>
          parseMcpCall('set_editor_shortcut', { slot, accelerator: invalid }),
        ).toThrow(
          expect.objectContaining({ code: 'invalid-input', effect: 'none' }),
        )
      },
    )

    test('moving LiveEditor to a display above or to the left accepts negative coordinates', () => {
      // Arrange
      const bounds = { x: -200, y: -160, width: 320, height: 8192 }

      // Act + Assert
      expect(
        IPC_ARG_SCHEMAS['live-editor-window-set-bounds'].parse([bounds]),
      ).toEqual([{ x: -200, y: -160, width: 320, height: 8192 }])
      expect(parseMcpCall('set_editor_bounds', bounds).args).toEqual({
        x: -200,
        y: -160,
        width: 320,
        height: 8192,
      })
    })

    test.each([
      { width: 319, height: 600 },
      { width: 10000, height: 600 },
      { width: 600, height: 319 },
      { width: 600, height: 8193 },
    ])('IPC and MCP reject a LiveEditor resize to $width × $height', (size) => {
      // Arrange
      const bounds = { x: 0, y: 0, ...size }

      // Act + Assert
      expect(() =>
        IPC_ARG_SCHEMAS['live-editor-window-set-bounds'].parse([bounds]),
      ).toThrow(ZodError)
      expect(() => parseMcpCall('set_editor_bounds', bounds)).toThrow(
        expect.objectContaining({ code: 'invalid-input', effect: 'none' }),
      )
    })

    test('MCP accepts the minimum documented origin and an exact maximum bottom edge', () => {
      // Arrange
      const bounds = { x: -16_777_216, y: 16_769_024, width: 320, height: 8192 }

      // Act
      const call = parseMcpCall('set_editor_bounds', bounds)

      // Assert
      expect(call.args).toEqual({
        x: -16_777_216,
        y: 16_769_024,
        width: 320,
        height: 8192,
      })
    })

    test.each([
      { x: 16_777_217, y: 0 },
      { x: 0, y: -16_777_217 },
      { x: 0, y: 16_769_025 },
    ])(
      'MCP rejects coordinates outside the exact native bounds at $x, $y',
      (origin) => {
        // Arrange
        const bounds = { ...origin, width: 480, height: 8192 }

        // Act + Assert
        expect(() => parseMcpCall('set_editor_bounds', bounds)).toThrow(
          expect.objectContaining({ code: 'invalid-input', effect: 'none' }),
        )
      },
    )
  })
})
