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

import { RELEASE_STAGE } from '@corelive/desktop-contract/release-stage'
import {
  type ReactElement,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react'

// It imports nothing but React and files that import nothing else, and the picture is only an address.
import { SITE_FAILURE_TITLE } from '@/components/failureTitles'
import { describeFailure, describeNext, useRecovery } from '@/hooks/useRecovery'
import { isConnectionError } from '@/lib/isConnectionError'
import { forgetTry, isAfterTry, noteTry } from '@/lib/lastTry'

import appIcon from './(site)/_components/app-icon.png'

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
  .ge-bar, .ge-note { border-color: #2e2e2e !important; }
  .ge-text { color: #a3a3a3 !important; }
  .ge-ink { color: #fafafa !important; }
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
  .ge-button:focus-visible, .ge-link:focus-visible { outline: 2px solid #737373; outline-offset: 0; }
  .ge-plain { text-decoration: none; }
  .ge-main { padding-top: 48px; }
  .ge-title { font-size: 28px; }
  @media (min-width: 640px) { .ge-main { padding-top: 14vh; } .ge-title { font-size: 36px; } }
  /* A sentence that gets shorter, or a second line below the button, moves nothing. */
  .ge-reason-connection { min-height: 2lh; }
  @media (max-width: 639px) { .ge-reason-connection { min-height: 3lh; } .ge-reason-server { min-height: 2lh; } .ge-status { min-height: 40px !important; } }
  @media (max-width: 389px) { .ge-reason-site { min-height: 2lh; } }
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
// importing a single design token. The measures are the ones of `SiteMessage`, so
// that this page looks like the other error pages.
const pageStyle = {
  minHeight: '100vh',
  backgroundColor: '#ffffff', // Default --background, oklch(1 0 0)
  color: '#0a0a0a', // Default --foreground, oklch(0.145 0 0)
  fontFamily:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  WebkitFontSmoothing: 'antialiased' as const,
}

const barStyle = { borderBottom: '1px solid #e5e5e5' } // Default --border, oklch(0.922 0 0)

const columnStyle = {
  width: '100%',
  maxWidth: '1212px',
  margin: '0 auto',
  paddingLeft: '16px',
  paddingRight: '16px',
}

const nameStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  minHeight: '64px',
  fontSize: '1rem',
  fontWeight: 600,
  color: 'inherit',
}

/** The same as `StageLabel`, which needs the stylesheet. */
const stageStyle = { fontSize: '0.8125rem', fontWeight: 400, color: '#737373' }

const iconStyle = {
  borderRadius: '6px',
  boxShadow: '0 0 0 1px rgba(10, 10, 10, 0.1)',
}

const messageStyle = { maxWidth: '36rem' }

const titleStyle = {
  outline: 'none',
  margin: 0,
  fontWeight: 600,
  lineHeight: 1.25,
  letterSpacing: '-0.025em',
  textWrap: 'balance' as const,
}

const descriptionStyle = {
  margin: '12px 0 0',
  fontSize: '1.125rem',
  textWrap: 'pretty' as const,
  lineHeight: 1.55,
  color: '#737373', // Default --muted-foreground, oklch(0.556 0 0); AA on white (4.7:1)
}

const statusStyle = {
  margin: '8px 0 0',
  minHeight: '20px',
  lineHeight: 1.5,
  fontSize: '0.8125rem',
  color: '#737373',
}

const noteStyle = {
  margin: '40px 0 64px',
  borderTop: '1px solid #e5e5e5',
  paddingTop: '16px',
  fontSize: '0.8125rem',
  lineHeight: 1.6,
  color: '#737373',
}

const lineStyle = { margin: '0 0 4px' }

const linkStyle = {
  color: '#0a0a0a',
  textDecoration: 'underline',
  textUnderlineOffset: '4px',
}

// Only for a screen reader.
const unseenStyle = {
  position: 'absolute' as const,
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap' as const,
}

const actionsStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: '8px',
  marginTop: '24px',
}

const buttonStyle = {
  appearance: 'none' as const,
  display: 'inline-flex',
  alignItems: 'center',
  cursor: 'pointer',
  border: '1px solid #171717',
  borderRadius: '8px',
  backgroundColor: '#171717', // Default --primary, oklch(0.205 0 0)
  color: '#fafafa', // Default --primary-foreground, oklch(0.985 0 0)
  fontSize: '0.875rem',
  fontWeight: 500,
  justifyContent: 'center',
  // Both words of the first button fit, so the second one stays where it is.
  minWidth: '96px',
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

/** Writes the first half of a report, like `createReportUrl` does for the other error pages. Everybody can read a
 * report, so of the address it gets only the first part, and only when that is one of ours.
 * @example writeReportUrl('/home', undefined)
 */
function writeReportUrl(pathname: string, digest: string | undefined): string {
  const [page] =
    /^\/(?:$|(?:download|exp|help|home|login|privacy|settings|sign-up)\b)/.exec(
      pathname,
    ) ?? []
  const facts = [
    page && `Page: ${page}`,
    `Time: ${new Date().toISOString()}`,
    digest && `Code: ${digest}`,
  ].filter(Boolean)
  return `https://github.com/laststance/corelive/issues/new?${new URLSearchParams(
    {
      title: 'The site could not open',
      body: `${facts.join('\n')}\n\nWhat I did before:`,
    },
  ).toString()}`
}

/** Only a new document fetches a new bundle. */
function loadAgain(): void {
  noteTry()
  window.location.reload()
}

/** The address never changes while this page stands there. */
const neverChanges = (): (() => void) => () => undefined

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

/**
 * Last-resort recovery screen shown when the root layout itself throws; renders
 * its own document. Rendered
 * automatically by Next.js as the global error boundary.
 *
 * It says and does the same as `error.tsx`. Only "Try again" always loads a new document, because a
 * retry would draw the same root layout, and only a new document fetches a new bundle.
 *
 * @param props - Next.js error-boundary props
 * @param props.error - The caught error (its `digest` is set for server errors)
 * @returns A page with "Try again" and the way to the start page
 * @example
 * // Rendered automatically by Next.js when the root layout subtree throws.
 */
const GlobalError = function GlobalError({
  error,
}: GlobalErrorProps): ReactElement {
  useReportRootError(error)
  const pathname = useSyncExternalStore(
    neverChanges,
    () => window.location.pathname,
    () => '/',
  )
  const recovery = useRecovery({
    open: loadAgain,
    asksFirst: true,
    hasFailedAgain: isAfterTry,
    reopen: loadAgain,
  })
  const { state, isTrying, lastTry, tryAgain } = recovery
  const cause = isConnectionError(error)
    ? 'connection'
    : error.digest === undefined
      ? 'site'
      : 'server'
  const pageRef = useRef<HTMLDivElement>(null)
  /** Without a connection, or an answer, every link of this website leads to the error page of the browser. */
  const hasSite = state === 'failed' && lastTry?.result !== 'silent'
  const hasExit = hasSite && pathname !== '/'
  useEffect(() => {
    // The link can go while the keyboard stands on it.
    if (!hasSite && document.activeElement === document.body)
      pageRef.current?.querySelector('button')?.focus()
  }, [hasSite])
  useEffect(() => {
    document.title = `${SITE_FAILURE_TITLE} | CoreLive`
    // After a try that did not help, the button is where somebody goes on.
    pageRef.current
      ?.querySelector<HTMLElement>(lastTry === null ? 'h1' : 'button')
      ?.focus()
    forgetTry()
    // Only the first moment counts; a later try keeps the keyboard where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const name = (
    <>
      {/* When the picture is missing too, the name is enough. */}
      <img
        src={appIcon.src}
        alt=""
        width={28}
        height={28}
        style={iconStyle}
        onError={({ currentTarget }) => {
          currentTarget.style.display = 'none'
        }}
      />
      <span>
        CoreLive{' '}
        {RELEASE_STAGE ? (
          <span style={stageStyle} className="ge-text">
            {RELEASE_STAGE}
          </span>
        ) : null}
      </span>
    </>
  )
  return (
    <html lang="en" data-mode={readSavedMode()} suppressHydrationWarning>
      <head>
        <title>{`${SITE_FAILURE_TITLE} | CoreLive`}</title>
        <style>{STYLES}</style>
      </head>
      <body style={pageStyle}>
        <header style={barStyle} className="ge-bar">
          <div style={columnStyle}>
            {/* A new document, because the router of this one is broken. */}
            {hasSite ? (
              <a href="/" style={nameStyle} className="ge-link ge-plain">
                {name}
              </a>
            ) : (
              <span style={nameStyle}>{name}</span>
            )}
          </div>
        </header>
        <main style={columnStyle} className="ge-main">
          <div ref={pageRef} style={messageStyle}>
            <h1 tabIndex={-1} style={titleStyle} className="ge-title">
              {SITE_FAILURE_TITLE}
            </h1>
            <div role="alert">
              <p
                style={descriptionStyle}
                className={`ge-text ge-reason-${cause}`}
              >
                {describeFailure(recovery, cause)}
              </p>
              <p style={descriptionStyle} className="ge-text">
                {/* Only the signed-in pages can hold changes of finished lines. */}
                {/^\/(?:exp|home|settings)\b/.test(pathname)
                  ? 'A failed page does not delete finished lines. If you just changed something, check it when the page is back.'
                  : 'CoreLive for Mac works without this website.'}
              </p>
            </div>
            <div style={actionsStyle}>
              <button
                type="button"
                onClick={tryAgain}
                // A disabled button would lose the keyboard.
                aria-disabled={isTrying}
                style={buttonStyle}
                className="ge-button ge-first"
              >
                {isTrying ? 'Trying…' : 'Try again'}
              </button>
              {hasExit ? (
                <a
                  href="/"
                  style={secondaryButtonStyle}
                  className="ge-button ge-plain ge-second"
                >
                  Start page
                </a>
              ) : null}
            </div>
            <p role="status" style={statusStyle} className="ge-text ge-status">
              {describeNext(
                recovery,
                'Wait a few minutes, then try once more.',
              )}
            </p>
            {/* A lost connection is nothing to report. */}
            {state === 'failed' ? (
              <div style={noteStyle} className="ge-text ge-note">
                <p style={lineStyle}>
                  Does it keep failing?{' '}
                  {lastTry?.result === 'silent'
                    ? 'The website may be down for everybody, and then only waiting helps.'
                    : 'Open this address in a private window. If it works there, an extension of your browser can be the cause.'}
                </p>
                <p style={lineStyle}>
                  <a
                    target="_blank"
                    rel="noopener noreferrer"
                    href={writeReportUrl(pathname, error.digest)}
                    style={linkStyle}
                    className="ge-link ge-ink"
                  >
                    Report it on GitHub
                    <span style={unseenStyle}> (opens in a new tab)</span>
                  </a>
                </p>
                <p style={lineStyle}>
                  You need an account there, and everybody can read the report.
                </p>
                <p style={lineStyle}>
                  CoreLive for Mac needs no website and no account:{' '}
                  <a
                    href="https://github.com/laststance/corelive/releases/latest"
                    style={linkStyle}
                    className="ge-link ge-ink"
                  >
                    Download it from GitHub
                  </a>
                </p>
              </div>
            ) : null}
          </div>
        </main>
      </body>
    </html>
  )
}

export default GlobalError
