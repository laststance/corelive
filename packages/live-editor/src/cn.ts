import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * Registers the DESIGN.md type utilities as font-size classes. Without this, a component's stock
 * `text-sm` stays in the class list and overrides the tier the caller asked for.
 */
const mergeClasses = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          type: [
            'hero',
            'h1',
            'h2',
            'h3',
            'lead',
            'body',
            'small',
            'caption',
            'data',
          ],
        },
        'settings-label',
      ],
    },
  },
})

/**
 * Joins class names and drops earlier Tailwind classes that a later one replaces.
 * Every shared and app component calls it to combine its own classes with the caller's.
 * @param inputs - Strings, arrays or condition maps accepted by clsx.
 * @returns One class string where the last conflicting class wins.
 * @example cn('text-sm leading-none', 'settings-label') // => 'settings-label'
 */
export function cn(...inputs: ClassValue[]) {
  return mergeClasses(clsx(inputs))
}
