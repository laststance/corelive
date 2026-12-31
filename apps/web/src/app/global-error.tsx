'use client'

/**
 * @fileoverview Root-layout (global) error boundary for the App Router.
 *
 * `src/app/error.tsx` only catches throws inside the page subtree; it cannot
 * catch a throw from the root layout itself or its direct children (the Redux
 * provider, `<ElectronStartupSync />`, the toaster). Those escalate here. With
 * no `global-error.tsx`, they fall through to Next.js's stark built-in crash
 * screen — the exact outcome the Electron version-skew fix set out to prevent.
 *
 * Because `global-error` REPLACES the root layout, it renders its own
 * `<html>`/`<body>` and is intentionally dependency-free: no shadcn UI, no
 * design tokens, no logger, no global stylesheet. Every such import is a way
 * for the last line of defense to fail in precisely the situation it exists to
 * catch (a root-layout / provider / CSS failure re-triggering through the same
 * import graph). Styling is inline and deliberately plain, but the hex values
 * are hand-matched to the shadcn Default light palette (the applied default
 * theme) so the backstop matches a fresh install without importing a token.
 *
 * @module app/global-error
 */

import {
  type ReactElement,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'

interface GlobalErrorProps {
  /** The error React caught while rendering the root layout subtree. */
  error: Error & { digest?: string }
  /** Reads the data again and draws the whole page again. */
  retry: () => void
}

/**
 * Colors for a dark screen, laid over the light ones below. It is plain CSS, because the stylesheet of
 * the app may be what failed. A theme that the person saved beats the setting of the Mac.
 */
const DARK_RULES = `
  body { background-color: #0a0a0a !important; color: #fafafa !important; }
  .ge-card { background-color: #171717 !important; border-color: #2e2e2e !important; }
  .ge-text { color: #a3a3a3 !important; }
  .ge-first { background-color: #e5e5e5 !important; border-color: #e5e5e5 !important; color: #171717 !important; }
  .ge-second { color: #fafafa !important; border-color: #404040 !important; }
`
const STYLES = `
  :root { color-scheme: light dark; }
  :root[data-mode='light'] { color-scheme: light; }
  :root[data-mode='dark'] { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; }
  .ge-button { font-family: inherit; }
  .ge-button:focus-visible, .ge-link:focus-visible { outline: 2px solid #737373; outline-offset: 2px; }
  @media (pointer: coarse) { .ge-button { min-height: 44px !important; } .ge-link { display: inline-flex; align-items: center; min-height: 44px; } }
  @media (prefers-color-scheme: dark) { :root:not([data-mode='light']) { ${DARK_RULES} } }
  :root[data-mode='dark'] { ${DARK_RULES} }
`

/** Reads light or dark from the saved theme; "system", nothing and blocked storage follow the Mac.
 * @example readSavedMode() // => 'dark' for 'harbor-dark'
 */
function readSavedMode(): 'light' | 'dark' | undefined {
  try {
    const theme = window.localStorage.getItem('corelive-theme') ?? ''
    if (/(^|-)dark$/.test(theme)) return 'dark'
    if (/(^|-)light$/.test(theme)) return 'light'
  } catch {
    // Blocked storage, or the server: the Mac decides.
  }
  return undefined
}

// Inline, token-free styles: global-error must not depend on globals.css, which
// may be exactly what failed to load. Plain values keep the backstop standing.
// The hex values are hand-matched to the shadcn Default light palette (the
// registry's oklch tokens converted to sRGB), the applied default theme, without
// importing a single design token.
const pageStyle = {
  minHeight: '100vh',
  display: 'flex',
  // The same place as on the other error pages.
  alignItems: 'flex-start',
  justifyContent: 'center',
  padding: '22vh 16px 16px',
  backgroundColor: '#ffffff', // Default --background, oklch(1 0 0)
  color: '#0a0a0a', // Default --foreground, oklch(0.145 0 0)
  fontFamily:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
}

const cardStyle = {
  maxWidth: '28rem',
  width: '100%',
  border: '1px solid #e5e5e5', // Default --border, oklch(0.922 0 0)
  borderRadius: '14px',
  backgroundColor: '#ffffff', // Default --card, oklch(1 0 0); the border lifts it
  padding: '32px',
  boxShadow: '0 1px 2px rgba(10, 10, 10, 0.05)',
}

const titleStyle = {
  outline: 'none',
  margin: '0 0 8px',
  fontSize: '1.125rem',
  fontWeight: 600,
}

const descriptionStyle = {
  margin: '0 0 24px',
  fontSize: '0.9375rem',
  textWrap: 'pretty' as const,
  lineHeight: 1.6,
  color: '#737373', // Default --muted-foreground, oklch(0.556 0 0); AA on white (4.7:1)
}

const nameStyle = {
  margin: '0 0 16px',
  fontSize: '0.8125rem',
  fontWeight: 500,
  color: '#737373',
}

const noteStyle = {
  margin: '24px 0 0',
  fontSize: '0.8125rem',
  lineHeight: 1.6,
  color: '#737373',
}

const linkStyle = {
  color: 'inherit',
  textDecoration: 'underline',
  textUnderlineOffset: '4px',
}

// Row holding the retry + reload escape side by side.
const actionsStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '8px',
}

const buttonStyle = {
  appearance: 'none' as const,
  cursor: 'pointer',
  border: '1px solid #171717',
  borderRadius: '8px',
  backgroundColor: '#171717', // Default --primary, oklch(0.205 0 0)
  color: '#fafafa', // Default --primary-foreground, oklch(0.985 0 0)
  fontSize: '0.875rem',
  fontWeight: 500,
  minHeight: '36px',
  padding: '0 16px',
}

// The quieter second way.
const secondaryButtonStyle = {
  ...buttonStyle,
  backgroundColor: 'transparent',
  color: '#171717',
  border: '1px solid #e5e5e5', // Default --border hairline, calmer than the filled retry
}

/**
 * Logs the root-level boundary error once per error to the console — the only
 * sink global-error trusts at this layer. A deliberately LOCAL hook rather than
 * the app's `useCycleEffect`: the last line of defense must not re-enter the
 * app's effect/logging import graph, which may be exactly what failed. The
 * console call is guarded so a logging failure can never crash the recovery UI.
 *
 * @param error - The error the root layout boundary caught
 * @returns Nothing; fires a guarded console.error on mount and on error change
 * @example
 * useReportRootError(new Error('boom')) // logs '[global-error] Root layout boundary caught:'
 */
function useReportRootError(error: Error & { digest?: string }): void {
  useEffect(() => {
    try {
      console.error('[global-error] Root layout boundary caught:', error)
    } catch {
      // Intentionally empty: logging must never break the last line of defense.
    }
  }, [error])
}

/** Tells the page when the connection goes or comes back.
 * @example useSyncExternalStore(subscribeToConnection, () => !navigator.onLine, () => false)
 */
function subscribeToConnection(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return (): void => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/** A slow connection needs some seconds to read the data again. Until then the button says "Trying…". */
const RETRY_TAKES_MS = 5_000

/**
 * Last-resort recovery screen shown when the root layout itself throws; renders
 * its own document. Rendered
 * automatically by Next.js as the global error boundary.
 *
 * @param props - Next.js error-boundary props
 * @param props.error - The caught error (its `digest` is set for server errors)
 * @param props.retry - Reads the data again and draws the page again
 * @returns A page with "Try again" and "Reload the page"; the second one also replaces an old bundle
 * @example
 * // Rendered automatically by Next.js when the root layout subtree throws.
 */
const GlobalError = function GlobalError({
  error,
  retry,
}: GlobalErrorProps): ReactElement {
  useReportRootError(error)
  const [isTrying, setIsTrying] = useState(false)
  const [hasFailedAgain, setHasFailedAgain] = useState(false)
  const isOffline = useSyncExternalStore(
    subscribeToConnection,
    () => !navigator.onLine,
    () => false,
  )
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.title = 'This site could not open | CoreLive'
    titleRef.current?.focus()
  }, [])

  return (
    <html lang="en" data-mode={readSavedMode()} suppressHydrationWarning>
      <head>
        <title>This site could not open | CoreLive</title>
        <style>{STYLES}</style>
      </head>
      <body style={pageStyle}>
        <div style={cardStyle} className="ge-card" role="alert">
          <p style={nameStyle} className="ge-text">
            CoreLive
          </p>
          <h1 ref={titleRef} tabIndex={-1} style={titleStyle}>
            This site could not open
          </h1>
          <p style={descriptionStyle} className="ge-text">
            Something went wrong while it loaded.
            {isOffline ? ' You are offline. Check your connection.' : ''} Reload
            the page. A failed page does not delete finished lines.
          </p>
          <div style={actionsStyle}>
            {/* A retry draws the same root layout; only a new document fetches a new bundle. */}
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={buttonStyle}
              className="ge-button ge-first"
            >
              Reload the page
            </button>
            <button
              type="button"
              onClick={() => {
                if (isTrying) return
                setIsTrying(true)
                setHasFailedAgain(false)
                // This page goes away when the retry helps. If it is still here, it did not. The clock starts
                // first, because a retry that throws would leave the button locked.
                setTimeout(() => {
                  setIsTrying(false)
                  setHasFailedAgain(true)
                }, RETRY_TAKES_MS)
                retry()
              }}
              // A disabled button would lose the keyboard.
              aria-disabled={isTrying}
              style={secondaryButtonStyle}
              className="ge-button ge-second"
            >
              {isTrying ? 'Trying…' : 'Try again'}
            </button>
          </div>
          {hasFailedAgain ? (
            <p role="status" style={noteStyle} className="ge-text">
              Trying again did not help yet. Reload the page.
            </p>
          ) : null}
          <p style={noteStyle} className="ge-text">
            Does it keep failing?{' '}
            <a
              target="_blank"
              rel="noopener noreferrer"
              href={`https://github.com/laststance/corelive/issues/new?title=${encodeURIComponent('The site could not open')}${error.digest ? `&body=${encodeURIComponent(`Code: ${error.digest}`)}` : ''}`}
              style={linkStyle}
              className="ge-link"
            >
              Report it on GitHub
            </a>
            , where everybody can read it.
            {error.digest ? ` Code: ${error.digest}.` : ''}
          </p>
          <p style={noteStyle} className="ge-text">
            {/* A new document; the router of this one is broken. */}
            <a href="/" style={linkStyle} className="ge-link">
              Go to the start page
            </a>
          </p>
        </div>
      </body>
    </html>
  )
}

export default GlobalError
