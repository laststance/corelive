import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { RPCHandler } from '@orpc/server/node'
import { createServer } from 'vite'

import { createAppearanceFixture } from './qa-dashboard/appearanceFixture'

/** Views served by `qa-dashboard/main.tsx`; keep in sync with its `VIEWS`. */
const VIEWS = [
  'home',
  'skill-tree',
  'appearance',
  'sign-in-window',
  'error',
  'global-error',
] as const

const HELP = `pnpm qa:dashboard — isolated headless Dashboard fixture (no Clerk, no account API, no native window).

Usage: pnpm qa:dashboard [--help]

Views (select with ?view=<name> on the printed URL):
  home            Dashboard and category sidebar against an in-page fake oRPC router (default)
                  &activity=full    a normal year in ten categories
                  &activity=english the same year without Japanese names, for the pictures of the help
                  &activity=long    names at their limits, Japanese, emoji, one word without a space
                  &activity=empty   an empty account
                  &activity=retry   one failed heatmap request
  skill-tree      The Skill Tree (/skill-tree); every category is a skill
                  &skills=empty     no task from the old to-do list
                  &skills=none      tasks and no skill
  appearance      The Settings page (/settings) with a synthetic account shared across browser sessions
  sign-in-window  The sign-in window of CoreLive for Mac (/login-shell), 300 by 400 px
                  &signed=in  &mac=off (a browser tab)  &mac=old  &sign-in=fail  &editor=fail
  error           The page for a screen that failed; global-error is the one without styles
  global-error

The first three also take &network=slow (every answer takes 8 seconds) and &network=fail (none arrives).

Stdout: one JSON line {"url","pid","views"} once the server listens. Diagnostics go to stderr.
Desktop Settings has its own fixture: pnpm qa:settings.
Example: pnpm qa:dashboard, then pnpm qa:browser open "<url>?view=appearance"
`

const args = process.argv.slice(2)
// Arguments are parsed before any side effect (no server, no listener).
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(HELP)
  process.exit(0)
}
if (args.length > 0) {
  process.stderr.write(
    `qa:dashboard: unknown argument "${args[0]}" (ARGUMENT_UNKNOWN). Fix: pnpm qa:dashboard --help\n`,
  )
  process.exit(2)
}

// Test-only entry, outside Next's app tree; no real auth, native windows or account API.
const directory = fileURLToPath(new URL('./qa-dashboard', import.meta.url))
// One synthetic account per fixture process lets independent browser contexts observe each other's preference.
const appearance = new RPCHandler({
  dashboardAppearance: createAppearanceFixture(),
})
const server = await createServer({
  configFile: false,
  envDir: false,
  root: directory,
  plugins: [
    {
      name: 'synthetic-account-appearance',
      configureServer(dev): void {
        dev.middlewares.use((request, response, next) => {
          if (!request.url?.startsWith('/api/orpc/dashboardAppearance/'))
            return next()
          void appearance
            .handle(request, response, { prefix: '/api/orpc', context: {} })
            .then((result) => {
              if (!result.matched) next()
            }, next)
        })
      },
    },
  ],
  resolve: {
    alias: {
      '@': resolve(directory, '../../src'),
      '@clerk/nextjs': resolve(directory, 'clerk.ts'),
      'next/navigation': resolve(directory, 'navigation.ts'),
      'next/link': resolve(directory, 'link.tsx'),
      'next/image': resolve(directory, 'image.tsx'),
    },
  },
  oxc: { jsx: { runtime: 'automatic' } },
  define: { 'process.env.NODE_ENV': JSON.stringify('development') },
  css: { postcss: resolve(directory, '../..') },
  server: {
    host: '127.0.0.1',
    port: 0,
    open: false,
    fs: { allow: [resolve(directory, '../../../..')] },
  },
  logLevel: 'error',
})
await server.listen()
const address = server.httpServer?.address()
const port = typeof address === 'object' && address ? address.port : 0
process.stdout.write(
  `${JSON.stringify({ url: `http://127.0.0.1:${port}/`, pid: process.pid, views: VIEWS })}\n`,
)
process.once('SIGINT', () => void server.close())
process.once('SIGTERM', () => void server.close())
