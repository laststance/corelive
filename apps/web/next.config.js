import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { codeInspectorPlugin } from 'code-inspector-plugin'

import addressNames from './src/app/known-address/names.json' with { type: 'json' }

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const codeInspectorInjectTargets = [
  path.join(
    __dirname,
    'src',
    'components',
    'code-inspector',
    'CodeInspectorClient.tsx',
  ),
]
const isProductionBuild = process.env.NODE_ENV === 'production'
/** Names of this page are no reason to open it at once; `WrongAddress` asks. Whoever wants to sign out does not
 * expect Settings. */
const PAGE_TO_ASK_ABOUT = '/settings#account'

/**
 * Builds shared code-inspector options for Next.js dev bundlers.
 *
 * @param {'turbopack' | 'webpack'} bundler - Next.js bundler currently wiring the inspector loaders.
 * @returns {object} Options passed to `codeInspectorPlugin`.
 * @example
 * codeInspectorPlugin(createCodeInspectorOptions('turbopack'))
 */
function createCodeInspectorOptions(bundler) {
  return {
    bundler,
    hotKeys: ['altKey'],
    injectTo: codeInspectorInjectTargets,
    ...(bundler === 'turbopack' ? { dev: !isProductionBuild } : {}),
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep workspace TypeScript exports explicit for both supported dev/build bundlers.
  transpilePackages: ['@corelive/desktop-contract', '@corelive/live-editor'],
  images: { unoptimized: true },
  /**
   * Sends earlier Electron clients to the current sign-in window, and old addresses to their new ones.
   * @example (await nextConfig.redirects())[0].destination // '/login-shell'
   */
  async redirects() {
    return [
      {
        source: '/floating-navigator',
        destination: '/login-shell',
        permanent: true,
      },
      // EXP+ has taken the place of Skill Tree. CoreLive for Mac 0.36.0 and older opens the first one.
      { source: '/skill-tree', destination: '/exp', permanent: true },
      { source: '/help/skill-tree', destination: '/help/exp', permanent: true },
      {
        // The address above a reference page looks as if it had a page of its own.
        source: '/help/reference',
        destination: '/help#reference',
        permanent: false,
      },
    ]
  },
  /**
   * Sends an address that is a name we know, whatever its capital letters, to `app/known-address`, which leads to
   * the page. `fallback` comes after all pages. A rule in `redirects` comes before them and ignores capital letters,
   * so it would lead `/download` to itself, and it would hand on the query of a foreign address.
   * @example (await nextConfig.rewrites()).fallback[0].destination // '/known-address/:name'
   */
  async rewrites() {
    const names = Object.entries(addressNames)
      .filter(([, page]) => page !== PAGE_TO_ASK_ABOUT)
      // In a rule, a plus would repeat the letter before it.
      .map(([name]) => name.slice(1).replace('+', '\\+'))
    return {
      fallback: [
        {
          source: `/:name(${names.join('|')})`,
          destination: '/known-address/:name',
        },
      ],
    }
  },
  // Stable in Next.js 16 — auto-memoizes components via babel-plugin-react-compiler.
  reactCompiler: true,
  // Hide the Next.js dev tools indicator (the floating "N" logo overlay shown
  // only in `next dev`). It otherwise floats over the app UI during local web
  // and Electron development. Compile/runtime errors are still surfaced, and
  // this setting has no effect on production builds.
  devIndicators: false,
  // Turbopack configuration (Next.js 16+)
  // code-inspector-plugin enables Alt+click to jump to source code in IDE
  // Next dev evaluates this config before it sets NODE_ENV=development, so we
  // treat every non-production config load as dev while keeping builds closed.
  turbopack: {
    rules: codeInspectorPlugin(createCodeInspectorOptions('turbopack')),
  },
  // Performance optimizations
  experimental: {
    optimizeCss: true,
    // Without a connection a pressed link waits for it. Otherwise the browser puts its own error page in our place.
    useOffline: true,
    // Most visitors of the public pages come once. The styles in the page save them a request that
    // blocks the first paint; whoever comes back downloads about 22 KB again (measured in #281).
    inlineCss: true,
    optimizePackageImports: [
      '@radix-ui/react-alert-dialog',
      '@radix-ui/react-avatar',
      '@radix-ui/react-checkbox',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-popover',
      '@radix-ui/react-select',
      'lucide-react',
    ],
  },
  // Configure webpack for Electron environment and performance
  webpack: (config, { isServer, dev }) => {
    // Externalize database packages for client-side bundles (server-only)
    if (!isServer) {
      const originalExternals = config.externals || []
      config.externals = [
        ...(Array.isArray(originalExternals)
          ? originalExternals
          : [originalExternals]),
        ({ request }, callback) => {
          if (
            request === 'pg' ||
            request === 'drizzle-orm' ||
            request === 'dotenv' ||
            request?.startsWith('drizzle-orm/')
          ) {
            return callback(null, `commonjs ${request}`)
          }
          callback()
        },
      ]
    }

    // Code inspector plugin for development
    if (dev && !isServer) {
      const plugin = codeInspectorPlugin(createCodeInspectorOptions('webpack'))
      if (plugin) {
        if (Array.isArray(plugin)) {
          config.plugins.push(...plugin)
        } else {
          config.plugins.push(plugin)
        }
      } else {
        console.error('Code inspector plugin not found')
      }
    }

    return config
  },
}

export default nextConfig
