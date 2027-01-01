import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'

// Create mock objects that will be reused
const mockLog = {
  error: vi.fn((...args) => {
    // Console log to see what errors are happening
    if (args[1] instanceof Error) {
      console.error('[TEST]', args[0], args[1].message, args[1].stack)
    }
  }),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
}

const mockApp = {
  isDefaultProtocolClient: vi.fn(() => false),
  setAsDefaultProtocolClient: vi.fn(() => true),
  removeAsDefaultProtocolClient: vi.fn(() => true),
  on: vi.fn((_event, _callback) => {
    // Simulate proper event listener registration
    return undefined
  }),
  requestSingleInstanceLock: vi.fn(() => true),
}

const mockDialog = { showMessageBox: vi.fn(async () => ({ response: 0 })) }

const mockShell = {
  openExternal: vi.fn(async () => undefined),
}

// Mock modules using vi.doMock for better CommonJS support
vi.doMock('../logger.ts', () => ({
  log: mockLog,
}))

vi.doMock('electron', () => ({
  app: mockApp,
  shell: mockShell,
  dialog: mockDialog,
}))

describe('DeepLinkManager', () => {
  let DeepLinkManager
  let deepLinkManager
  let mockWindowManager
  let mockNotificationManager

  beforeEach(async () => {
    // Reset all mocks
    vi.clearAllMocks()

    // Create a consistent mock window instance that gets reused
    const mockWindow = {
      isMinimized: vi.fn(() => false),
      isVisible: vi.fn(() => true),
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: {
        send: vi.fn(),
        isDestroyed: vi.fn(() => false),
      },
    }

    // Create mock dependencies
    mockWindowManager = {
      hasMainWindow: vi.fn(() => true),
      getMainWindow: vi.fn(() => mockWindow), // Return the same instance every time
      restoreFromTray: vi.fn(),
      getLiveEditorWindow: vi.fn(() => null),
      // A link to a task, a view or a search opens the Dashboard in the browser.
      getDashboardOrigin: vi.fn(() => 'https://corelive.app'),
    }

    mockNotificationManager = {
      showNotification: vi.fn(),
    }

    // Clear module cache and reimport to get fresh mocked instance
    vi.resetModules()

    // Import DeepLinkManager using dynamic ESM import (works with CommonJS modules)
    // Electron managers expose the same named export used by the lazy loader.
    const module = await import('../DeepLinkManager.ts?t=' + Date.now())
    DeepLinkManager = module.DeepLinkManager
    deepLinkManager = new DeepLinkManager(
      mockWindowManager,
      mockNotificationManager,
      mockApp, // Pass the mocked app as 3rd parameter for dependency injection
    )
  })

  afterEach(() => {
    if (deepLinkManager) {
      deepLinkManager.cleanup()
    }
  })

  describe('initialization', () => {
    test('should initialize deep linking correctly', () => {
      deepLinkManager.initialize()

      expect(mockApp.setAsDefaultProtocolClient).toHaveBeenCalledWith(
        'corelive',
      )
      // Note: 'open-url' listener is registered in main.ts BEFORE app.whenReady()
      // for macOS early event handling. Only 'second-instance' is registered here.
      expect(mockApp.on).toHaveBeenCalledWith(
        'second-instance',
        expect.any(Function),
      )
      expect(deepLinkManager.isInitialized).toBe(true)
    })

    test('should not initialize twice', () => {
      deepLinkManager.initialize()
      deepLinkManager.initialize()

      expect(mockApp.setAsDefaultProtocolClient).toHaveBeenCalledTimes(1)
    })
  })

  describe('URL parsing', () => {
    beforeEach(() => {
      deepLinkManager.initialize()
    })

    test('should parse valid deep link URLs', () => {
      const url = 'corelive://task/123?priority=high'
      const parsed = deepLinkManager.parseDeepLinkUrl(url)

      expect(parsed).toEqual({
        action: 'task',
        path: '/123',
        params: { priority: 'high' },
        hash: '',
        originalUrl: 'corelive://task/123?priority=high',
      })
    })

    test('should return null for invalid URLs', () => {
      const url = 'https://example.com/task/123'
      const parsed = deepLinkManager.parseDeepLinkUrl(url)

      expect(parsed).toBeNull()
    })

    test('should handle URLs without parameters', () => {
      const url = 'corelive://view/completed'
      const parsed = deepLinkManager.parseDeepLinkUrl(url)

      expect(parsed).toEqual({
        action: 'view',
        path: '/completed',
        params: {},
        hash: '',
        originalUrl: 'corelive://view/completed',
      })
    })
  })

  describe('task actions', () => {
    beforeEach(() => {
      deepLinkManager.initialize()
    })

    test('opens the task in the browser at /home?focus=<id>', async () => {
      // Arrange: a `corelive://task/123` deep link (path `/123`, no params).

      // Act
      await deepLinkManager.handleTaskAction('/123', {})

      // Assert: the task surfaces in the Dashboard, not a (now-gone) main renderer.
      expect(mockShell.openExternal).toHaveBeenCalledWith(
        'https://corelive.app/home?focus=123',
      )
    })

    test('percent-encodes an untrusted task id before opening the browser', async () => {
      // Arrange: a deep-link path id carrying URL-significant characters.

      // Act
      await deepLinkManager.handleTaskAction('/a b&c', {})

      // Assert: the id is encoded so it cannot break out of the query value.
      expect(mockShell.openExternal).toHaveBeenCalledWith(
        'https://corelive.app/home?focus=a%20b%26c',
      )
    })

    test('does nothing when the deep link carries no task id', async () => {
      // Arrange: empty path and no `id` param.

      // Act
      await deepLinkManager.handleTaskAction('/', {})

      // Assert: no browser is opened for an unaddressable task link.
      expect(mockShell.openExternal).not.toHaveBeenCalled()
    })
  })

  describe('create actions', () => {
    beforeEach(() => {
      deepLinkManager.initialize()
    })

    test('corelive://create surfaces the desktop panel once and never opens the browser', async () => {
      // Arrange: a bare `corelive://create` deep link.

      // Act: the real open-url path.
      const handled = await deepLinkManager.handleDeepLink('corelive://create')

      // Assert: handleDeepLink's single ensureWindowVisible() reveal is the
      // only surfacing, and no browser tab opens.
      expect(handled).toBe(true)
      expect(mockWindowManager.restoreFromTray).toHaveBeenCalledTimes(1)
      expect(mockShell.openExternal).not.toHaveBeenCalled()
    })

    test('corelive://create with prefill params still opens no browser tab', async () => {
      // Arrange: legacy prefill params are dropped because LiveEditor is free text.

      // Act
      await deepLinkManager.handleDeepLink(
        'corelive://create?title=Buy%20milk&description=2%20liters',
      )

      // Assert
      expect(mockWindowManager.restoreFromTray).toHaveBeenCalledTimes(1)
      expect(mockShell.openExternal).not.toHaveBeenCalled()
    })

    test('a corelive://create stored before the app was ready is surfaced exactly once', async () => {
      // Arrange: the link arrived before ready and was parked as the pending URL.
      deepLinkManager.pendingUrl = 'corelive://create'

      // Act
      deepLinkManager.processPendingUrl()
      await vi.waitFor(() => {
        expect(mockWindowManager.restoreFromTray).toHaveBeenCalledTimes(1)
      })
      deepLinkManager.processPendingUrl()

      // Assert: the pending URL was consumed, so the second call is a no-op.
      expect(mockWindowManager.restoreFromTray).toHaveBeenCalledTimes(1)
      expect(mockShell.openExternal).not.toHaveBeenCalled()
    })

    test('corelive://create without a WindowManager does not throw', async () => {
      // Arrange: the link arrives before the WindowManager exists.
      deepLinkManager.windowManager = null

      // Act
      const handled = await deepLinkManager.handleDeepLink('corelive://create')

      // Assert: handled without a crash, an error notification, or a browser tab.
      expect(handled).toBe(true)
      expect(mockNotificationManager.showNotification).not.toHaveBeenCalled()
      expect(mockShell.openExternal).not.toHaveBeenCalled()
    })
  })

  describe('view actions', () => {
    beforeEach(() => {
      deepLinkManager.initialize()
    })

    test('opens the view in the browser at /<view> with its params', async () => {
      // Arrange: a `corelive://view/completed?filter=recent` deep link.

      // Act
      await deepLinkManager.handleViewAction('/completed', { filter: 'recent' })

      // Assert: the view opens in the Dashboard at the matching route.
      expect(mockShell.openExternal).toHaveBeenCalledWith(
        'https://corelive.app/completed?filter=recent',
      )
    })
  })

  describe('search actions', () => {
    beforeEach(() => {
      deepLinkManager.initialize()
    })

    test('opens a decoded search as one Dashboard journal query', async () => {
      // Arrange
      const url = 'corelive://search?query=+R%26D%0A+notes+'

      // Act
      await deepLinkManager.handleDeepLink(url)

      // Assert
      expect(mockShell.openExternal).toHaveBeenCalledWith(
        'https://corelive.app/home?search=R%26D+notes&filter=completed#journal',
      )
      expect(mockDialog.showMessageBox).not.toHaveBeenCalled()
    })

    test.each([
      [
        'corelive://search',
        'https://corelive.app/home?filter=completed#journal',
      ],
      [
        'corelive://search?query=+%0D%0A+&filter=completed',
        'https://corelive.app/home?filter=completed#journal',
      ],
    ])('opens the journal for an empty search link %s', async (url, target) => {
      // Arrange
      const open = mockShell.openExternal

      // Act
      await deepLinkManager.handleDeepLink(url)

      // Assert
      expect(open).toHaveBeenCalledWith(target)
    })

    test('attaches rejected-search guidance to the visible LiveEditor', async () => {
      // Arrange
      const editor = { isVisible: () => true, isDestroyed: () => false }
      mockWindowManager.getLiveEditorWindow.mockReturnValue(editor)

      // Act
      await deepLinkManager.handleDeepLink('corelive://search?filter=pending')

      // Assert
      expect(mockDialog.showMessageBox).toHaveBeenCalledWith(editor, {
        type: 'info',
        title: 'Dashboard search',
        message:
          'Dashboard searches completed tasks. Open LiveEditor on your Mac for pending tasks.',
        buttons: ['OK'],
      })
      expect(mockShell.openExternal).not.toHaveBeenCalled()
    })

    test('explains a failed browser launch for a valid search even when notifications are unavailable', async () => {
      // Arrange
      deepLinkManager.setNotificationManager(null)
      mockShell.openExternal.mockRejectedValueOnce(
        new Error('Browser unavailable'),
      )

      // Act
      const opened = await deepLinkManager.handleDeepLink(
        'corelive://search?query=Release&filter=all',
      )

      // Assert
      expect(opened).toBe(false)
      expect(mockShell.openExternal).toHaveBeenCalledExactlyOnceWith(
        'https://corelive.app/home?search=Release&filter=all#journal',
      )
      expect(mockDialog.showMessageBox).toHaveBeenCalledExactlyOnceWith({
        type: 'info',
        title: 'Dashboard search',
        message:
          'The Dashboard could not open in your default browser. Open your browser and try the search link again.',
        buttons: ['OK'],
      })
    })

    test.each([
      [
        'overlong',
        'corelive://search?query=' + 'x'.repeat(201),
        'Shorten your search to 200 characters or fewer.',
      ],
      [
        'pending',
        'corelive://search?query=draft&filter=pending',
        'Dashboard searches completed tasks. Open LiveEditor on your Mac for pending tasks.',
      ],
      [
        'empty filter',
        'corelive://search?query=draft&filter=',
        'Choose the completed or all filter to search the Dashboard journal.',
      ],
      [
        'null character',
        'corelive://search?query=release%00',
        'Use plain text without null characters.',
      ],
    ])(
      'explains a rejected %s search even when notifications are unavailable',
      async (_reason, url, message) => {
        // Arrange
        deepLinkManager.setNotificationManager(null)

        // Act
        await deepLinkManager.handleDeepLink(url)

        // Assert
        expect(mockShell.openExternal).not.toHaveBeenCalled()
        expect(mockDialog.showMessageBox).toHaveBeenCalledWith({
          type: 'info',
          title: 'Dashboard search',
          message,
          buttons: ['OK'],
        })
      },
    )
  })

  describe('URL generation', () => {
    beforeEach(() => {
      deepLinkManager.initialize()
    })

    test('should generate deep link URLs', () => {
      const url = deepLinkManager.generateDeepLink('task', { id: '123' })
      expect(url).toBe('corelive://task?id=123')
    })

    test('should handle URL encoding', () => {
      const url = deepLinkManager.generateDeepLink('create', {
        title: 'Task with spaces',
        description: 'Description & symbols',
      })
      expect(url).toBe(
        'corelive://create?title=Task+with+spaces&description=Description+%26+symbols',
      )
    })

    test('should provide example URLs', () => {
      const examples = deepLinkManager.getExampleUrls()

      expect(examples).toHaveProperty('openTask')
      expect(examples).toHaveProperty('createTask')
      expect(examples).toHaveProperty('searchTasks')
      expect(examples).toHaveProperty('openView')

      expect(examples.openTask).toMatch(/^corelive:\/\/task\//)
      expect(examples.createTask).toMatch(/^corelive:\/\/create\?/)
      expect(examples.searchTasks).toMatch(/^corelive:\/\/search\?/)
      expect(examples.openView).toMatch(/^corelive:\/\/view\//)
    })
  })

  describe('window management', () => {
    beforeEach(() => {
      deepLinkManager.initialize()
    })

    test('surfaces LiveEditor (restoreFromTray) when a view deep link arrives', async () => {
      // Arrange: the main window is retired, so every deep-link "show the app"
      // path delegates to restoreFromTray — LiveEditor (or the login window
      // while signed out) is the front door.

      // Act: the real open-url path.
      const handled = await deepLinkManager.handleDeepLink(
        'corelive://view/home',
      )

      // Assert
      expect(handled).toBe(true)
      expect(mockWindowManager.restoreFromTray).toHaveBeenCalledTimes(1)
    })

    test('does not surface LiveEditor before the OAuth callback ticket is delivered', async () => {
      // Arrange: the OAuth deep link arrives while the app is still signed out.
      // Surfacing LiveEditor first would load the protected route with the
      // pre-login session; OAuthManager shows the initiating login window
      // itself once the ticket validates.
      const mockOAuthManager = {
        handleOAuthCallback: vi.fn(async () => undefined),
      }
      deepLinkManager.setOAuthManager(mockOAuthManager)

      // Act: the real open-url path, not the handler in isolation.
      const handled = await deepLinkManager.handleDeepLink(
        'corelive://oauth/callback?code=abc&state=xyz',
      )

      // Assert: the ticket reached OAuthManager and nothing pre-surfaced LiveEditor.
      expect(handled).toBe(true)
      expect(mockOAuthManager.handleOAuthCallback).toHaveBeenCalledTimes(1)
      expect(mockWindowManager.restoreFromTray).not.toHaveBeenCalled()
    })

    test('surfaces the app on a plain second launch', () => {
      // Act: the user opens the app again while it is already running.
      deepLinkManager.handleSecondInstance(['/Applications/CoreLive.app'], '/')

      // Assert
      expect(mockWindowManager.restoreFromTray).toHaveBeenCalledTimes(1)
    })

    test('leaves LiveEditor hidden when an MCP helper wakes the running owner', () => {
      // Arrange
      const args = ['/Applications/CoreLive.app', '--corelive-mcp-background']
      // Act
      deepLinkManager.handleSecondInstance(args, '/')
      // Assert
      expect(mockWindowManager.restoreFromTray).not.toHaveBeenCalled()
    })

    test('keeps LiveEditor hidden when a second launch carries the OAuth callback', async () => {
      // Arrange
      const mockOAuthManager = {
        handleOAuthCallback: vi.fn(async () => undefined),
      }
      deepLinkManager.setOAuthManager(mockOAuthManager)

      // Act: a protocol launch routed through the single-instance lock.
      deepLinkManager.handleSecondInstance(
        [
          '/Applications/CoreLive.app',
          'corelive://oauth/callback?code=abc&state=xyz',
        ],
        '/',
      )
      await vi.waitFor(() => {
        expect(mockOAuthManager.handleOAuthCallback).toHaveBeenCalledTimes(1)
      })

      // Assert: the ticket was delivered without a pre-login LiveEditor load.
      expect(mockWindowManager.restoreFromTray).not.toHaveBeenCalled()
    })
  })

  describe('cleanup', () => {
    test('should cleanup properly', () => {
      deepLinkManager.initialize()
      deepLinkManager.cleanup()

      expect(mockApp.removeAsDefaultProtocolClient).toHaveBeenCalledWith(
        'corelive',
      )
      expect(deepLinkManager.isInitialized).toBe(false)
    })
  })
})
