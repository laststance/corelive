import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { THEME_TOKENS } from '@corelive/live-editor/theme-tokens'
import { converter, formatHex, interpolate } from 'culori'
import { expect, test } from 'vitest'

import { contrastRatio } from './contrast'

const REPOSITORY = resolve(process.cwd(), '../..')

/** Lists the shipped component and style files that can draw a focus mark. */
const listStyleFiles = (): string[] =>
  ['packages/live-editor/src', 'apps/web/src', 'apps/desktop/renderer'].flatMap(
    (folder) =>
      readdirSync(join(REPOSITORY, folder), { recursive: true })
        .map((name) => join(folder, String(name)))
        .filter((name) => /\.(tsx|css)$/.test(name) && !/\.test\./.test(name)),
  )

// Value: protects=seeing where the keyboard is, on every theme; fails_when=a theme or a change of the mix leaves the ring under 3:1 on a surface that holds controls; no_claim=that each control draws the ring, which browser QA covers.
test.each(Object.entries(THEME_TOKENS))(
  'on the %s theme the focus ring stands out from every surface that holds controls',
  (_theme, tokens) => {
    // Arrange — the mix that base.css writes into every ring class.
    const mix = (ring: string, text: string): string =>
      formatHex(interpolate([ring, text], 'oklab')(0.25))
    const ring = mix(tokens['--ring'], tokens['--foreground'])
    const sidebarRing = mix(
      tokens['--sidebar-ring'],
      tokens['--sidebar-foreground'],
    )

    // Act
    const ratios = [
      contrastRatio(ring, tokens['--background']),
      contrastRatio(ring, tokens['--card']),
      contrastRatio(ring, tokens['--popover']),
      contrastRatio(ring, tokens['--muted']),
      contrastRatio(tokens['--destructive'], tokens['--background']),
      contrastRatio(tokens['--destructive'], tokens['--card']),
      contrastRatio(tokens['--destructive'], tokens['--popover']),
      contrastRatio(tokens['--destructive'], tokens['--muted']),
      contrastRatio(sidebarRing, tokens['--sidebar']),
    ]

    // Assert
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(3)
  },
)

// Value: protects=reading code in notes, with every text color of Settings; fails_when=code takes the text color again, or a theme leaves the main color under 4.5:1 on the code background; no_claim=the see-through LiveEditor over other windows.
test.each(Object.entries(THEME_TOKENS))(
  'on the %s theme code in a note can be read on its background',
  (_theme, tokens) => {
    // Arrange — MarkdownHighlights.tsx lays 9% of the main color under code; a screen mixes it in sRGB.
    const toRgb = converter('rgb')
    const page = toRgb(tokens['--background'])!
    const text = toRgb(tokens['--foreground'])!
    const codeBackground = formatHex({
      mode: 'rgb',
      r: 0.09 * text.r + 0.91 * page.r,
      g: 0.09 * text.g + 0.91 * page.g,
      b: 0.09 * text.b + 0.91 * page.b,
    })
    const highlights = readFileSync(
      join(REPOSITORY, 'apps/desktop/renderer/editor/MarkdownHighlights.tsx'),
      'utf8',
    )

    // Act
    const ratio = contrastRatio(tokens['--foreground'], codeBackground)

    // Assert
    expect(ratio).toBeGreaterThanOrEqual(4.5)
    expect(highlights).toMatch(/code: \{[^}]*color: 'var\(--foreground\)'/)
  },
)

// Value: protects=the ring color that the contrast test measures; fails_when=base.css maps the ring classes to another color; no_claim=none beyond protects.
test('ring classes use the measured mix', () => {
  // Arrange / Act
  const css = readFileSync(
    join(REPOSITORY, 'packages/live-editor/src/styles/base.css'),
    'utf8',
  ).replace(/\s+/g, ' ')

  // Assert
  expect(css).toContain(
    '--color-ring: color-mix(in oklab, var(--ring) 75%, var(--foreground));',
  )
  expect(css).toContain(
    '--color-sidebar-ring: color-mix( in oklab, var(--sidebar-ring) 75%, var(--sidebar-foreground) );',
  )
})

// Value: protects=text and surfaces that must have a theme color, like white text on the red Delete button; fails_when=a class names a color that base.css does not define, which Tailwind drops without an error; no_claim=that the chosen color is the right one.
test('every theme color that a component names exists', () => {
  // Arrange
  const css = readFileSync(
    join(REPOSITORY, 'packages/live-editor/src/styles/base.css'),
    'utf8',
  )
  const defined = new Set(
    [...css.matchAll(/--color-([a-z\d-]+):/g)].map(([, name]) => name),
  )

  // Act
  const missing = listStyleFiles().flatMap((file) =>
    [
      ...readFileSync(join(REPOSITORY, file), 'utf8').matchAll(
        /\b(?:bg|text|border|ring|fill|stroke|outline)-((?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|ring|chart|sidebar)(?:-[a-z\d]+)*)/g,
      ),
    ]
      .filter(([, name]) => !defined.has(name))
      .map(([style]) => `${file}: ${style}`),
  )

  // Assert
  expect(missing).toEqual([])
})

// Value: protects=the full strength of the ring in every control; fails_when=a component copied from shadcn brings its half-strength ring back, or a style uses the raw token; no_claim=controls that draw no ring at all.
test('no control draws a faded focus ring', () => {
  // Arrange — the slider's soft halo on hover is not a focus mark.
  const hoverHalo = 'packages/live-editor/src/ui/slider.tsx: ring-ring/50'

  // Act
  const faded = listStyleFiles().flatMap((file) =>
    [
      ...readFileSync(join(REPOSITORY, file), 'utf8').matchAll(
        /[^\s"'`]*(?:ring|outline)-(?:ring|sidebar-ring|destructive)\/\d+|(?:outline|box-shadow):[^;]*var\(--(?:sidebar-)?ring\)/g,
      ),
    ].map(([style]) => `${file}: ${style}`),
  )

  // Assert
  expect(faded).toEqual([hoverHalo])
})
