import { nativeImage, type NativeImage, type Tray } from 'electron'
import { afterEach, describe, expect, test, vi } from 'vitest'

// SystemTrayManager imports { app, Menu, nativeImage, Notification, Tray } from
// 'electron' at module load, so stub the module to let it import under Vitest.
// setMenuBarVisible is verified by spying on its collaborators (createTray,
// destroy, isSystemTraySupported), so these electron stubs are never exercised.
vi.mock('electron', () => ({
  app: { on: vi.fn() },
  Menu: { buildFromTemplate: vi.fn(() => ({})) },
  nativeImage: {
    createFromPath: vi.fn(),
    createEmpty: vi.fn(),
    createFromBuffer: vi.fn(),
  },
  Notification: vi.fn(),
  Tray: vi.fn(),
}))

vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

// Imported after the mocks so its `import { ... } from 'electron'` is stubbed.
import { SystemTrayManager } from '../SystemTrayManager'
import type { WindowManager } from '../WindowManager'

// A minimal stand-in Tray. hasTray() reads `this.tray !== null && !isDestroyed()`,
// so the stub needs a never-destroyed isDestroyed(); nothing touches the icon.
const fakeTray = { isDestroyed: () => false } as unknown as Tray

/**
 * Build a SystemTrayManager over a stub WindowManager (the constructor
 * requires one, but nothing under test here calls into it).
 *
 * @returns The manager, with its tray starting null.
 * @example
 * const { manager } = createManager()
 */
function createManager(): {
  manager: SystemTrayManager
} {
  const stubWindowManager = {} as unknown as WindowManager
  return {
    manager: new SystemTrayManager(stubWindowManager),
  }
}

/**
 * Mirror createTray's real side effect — assigning the private `tray` — so the
 * `if (this.tray)` idempotency guard sees a live tray on a later call, without
 * standing up the full nativeImage/Tray/Menu stack. The cast reaches the exact
 * private precondition under test and changes no production code.
 *
 * @param manager - The manager to mark as already showing a tray.
 */
function primeExistingTray(manager: SystemTrayManager): void {
  ;(manager as unknown as { tray: Tray | null }).tray = fakeTray
}

describe('SystemTrayManager.setMenuBarVisible (Show in Menu Bar toggle)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('hides the menu bar by tearing down the existing tray', async () => {
    // Arrange: a tray is already on screen, so this exercises the real
    // tear-down path rather than a no-op hide over an absent tray.
    const { manager } = createManager()
    primeExistingTray(manager)
    const destroySpy = vi.spyOn(manager, 'destroy').mockImplementation(() => {})
    const createSpy = vi.spyOn(manager, 'createTray')

    // Act
    const didApply = await manager.setMenuBarVisible(false)

    // Assert: the tray is torn down, no new tray is created, fallback mode is
    // armed so window-close minimizes (never .hide() into a gone tray), and the
    // caller hears success so the UI can persist the "hidden" choice.
    expect(destroySpy).toHaveBeenCalledTimes(1)
    expect(createSpy).not.toHaveBeenCalled()
    expect(manager.isFallbackMode()).toBe(true)
    expect(didApply).toBe(true)
  })

  test('shows the menu bar by creating a tray when none exists', async () => {
    // Arrange
    const { manager } = createManager()
    vi.spyOn(manager, 'isSystemTraySupported').mockReturnValue(true)
    const createSpy = vi
      .spyOn(manager, 'createTray')
      .mockResolvedValue(fakeTray)

    // Act
    const didApply = await manager.setMenuBarVisible(true)

    // Assert: a tray is created and fallback mode is cleared so window-close
    // hides to the tray again instead of minimizing.
    expect(createSpy).toHaveBeenCalledTimes(1)
    expect(manager.isFallbackMode()).toBe(false)
    expect(didApply).toBe(true)
  })

  test('never leaks a second tray icon when shown while already visible', async () => {
    // Arrange: a tray is already on screen (createTray previously set it).
    const { manager } = createManager()
    vi.spyOn(manager, 'isSystemTraySupported').mockReturnValue(true)
    const createSpy = vi
      .spyOn(manager, 'createTray')
      .mockResolvedValue(fakeTray)
    primeExistingTray(manager)

    // Act
    const didApply = await manager.setMenuBarVisible(true)

    // Assert: the existing tray is kept; the non-idempotent createTray is skipped.
    expect(createSpy).not.toHaveBeenCalled()
    expect(didApply).toBe(true)
  })

  test('treats showing on a platform without tray support as a successful no-op', async () => {
    // Arrange
    const { manager } = createManager()
    vi.spyOn(manager, 'isSystemTraySupported').mockReturnValue(false)
    const createSpy = vi.spyOn(manager, 'createTray')

    // Act
    const didApply = await manager.setMenuBarVisible(true)

    // Assert: mirrors setHideAppIcon — a non-darwin platform reports success
    // without acting, so the toggle never appears broken there.
    expect(createSpy).not.toHaveBeenCalled()
    expect(didApply).toBe(true)
  })

  test('reports failure when the tray cannot be created', async () => {
    // Arrange: createTray fails (e.g. icon load failure) and returns null.
    const { manager } = createManager()
    vi.spyOn(manager, 'isSystemTraySupported').mockReturnValue(true)
    vi.spyOn(manager, 'createTray').mockResolvedValue(null)

    // Act
    const didApply = await manager.setMenuBarVisible(true)

    // Assert: the UI must NOT persist "shown" when no tray actually appeared.
    expect(didApply).toBe(false)
  })

  test('createTray() keeps the existing tray instead of leaking a second one', async () => {
    // Arrange: a tray is already on screen. createTray() is reached from BOTH
    // boot (SystemIntegrationErrorHandler) and the live toggle / startup sync,
    // and those paths can interleave — a second build would overwrite this.tray
    // and orphan the first native Tray (a leaked menu-bar icon).
    const { manager } = createManager()
    primeExistingTray(manager)
    const supportedSpy = vi.spyOn(manager, 'isSystemTraySupported')

    // Act
    const result = await manager.createTray()

    // Assert: the live tray is returned and the whole build path is skipped
    // (the idempotency guard short-circuits before the platform check).
    expect(result).toBe(fakeTray)
    expect(supportedSpy).not.toHaveBeenCalled()
  })

  test('createTray() builds only one native tray when two creations race in flight', async () => {
    // Arrange: NO tray exists yet, so the sync hasTray() guard does not apply.
    // Let createTray run for real (the other tests prime a tray or mock it
    // wholesale) and make createTrayWithRetry yield once before returning — that
    // await is the interleave window where, without the in-flight promise guard,
    // a second concurrent caller slips past hasTray() and builds a second tray.
    const { manager } = createManager()
    vi.spyOn(manager, 'isSystemTraySupported').mockReturnValue(true)
    // createTrayIcon reads the filesystem; a truthy stub gets past its null check
    // (returning null would short-circuit before the race point).
    vi.spyOn(manager, 'createTrayIcon').mockReturnValue(
      {} as unknown as ReturnType<SystemTrayManager['createTrayIcon']>,
    )
    const createTrayWithRetrySpy = vi
      .spyOn(manager, 'createTrayWithRetry')
      .mockImplementation(async () => {
        // Yield so the second createTray() call runs before this.tray is set.
        await Promise.resolve()
        return fakeTray
      })
    // Post-construction steps touch the native tray; stub them to no-ops.
    vi.spyOn(manager, 'setTrayTooltipSafely').mockReturnValue(true)
    vi.spyOn(manager, 'setupTrayMenuSafely').mockReturnValue(true)
    vi.spyOn(manager, 'setupTrayEventsSafely').mockReturnValue(true)

    // Act: fire two creations concurrently.
    const [first, second] = await Promise.all([
      manager.createTray(),
      manager.createTray(),
    ])

    // Assert: the native tray is constructed exactly once and both callers get
    // that same instance — no orphaned, leaked menu-bar icon.
    expect(createTrayWithRetrySpy).toHaveBeenCalledTimes(1)
    expect(first).toBe(fakeTray)
    expect(second).toBe(fakeTray)
  })
})

// Value: protects=a menu bar icon without its files follows the menu bar like any other icon; fails_when=it is
// painted in a color, as the former orange square was; no_claim=how macOS tints it, checked in the VM.
test('the icon for a build without icon files is a colorless template image', () => {
  // Arrange
  const setTemplateImage = vi.fn()
  vi.mocked(nativeImage.createFromBuffer).mockReturnValueOnce({
    setTemplateImage,
  } as unknown as NativeImage)
  const { manager } = createManager()

  // Act
  const icon = manager.createFallbackIcon()

  // Assert
  expect(icon).not.toBeNull()
  expect(setTemplateImage).toHaveBeenCalledExactlyOnceWith(true)
  const pixels = vi.mocked(nativeImage.createFromBuffer).mock.calls.at(-1)![0]
  const colors = [...pixels].filter((_, index) => index % 4 !== 3)
  const alphas = [...pixels].filter((_, index) => index % 4 === 3)
  expect(colors.every((value) => value === 0)).toBe(true)
  expect(alphas.filter((value) => value === 255)).toHaveLength(80)
})
