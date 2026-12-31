import type { Article, Step, Way } from './types'

/** Settings of the Mac app. macOS has "System Settings", and the website has Settings of its own. */
const NAMES_SETTINGS = /(?<!System )Settings ▸/

/** The keys that open Settings, as the texts write them. */
const SETTINGS_KEYS = '[[⌘,]]'

/** Below a text, as `types.ts` explains the line break. `check-help.ts` checks the keys in it. */
export const SETTINGS_HINT = `\nTo open Settings, press ${SETTINGS_KEYS} in CoreLive, or choose **Settings…** in the ⋯ menu.`

const isAboutSettings = (value: unknown): boolean =>
  NAMES_SETTINGS.test(JSON.stringify(value ?? ''))

const withHint = (text: string): string => text + SETTINGS_HINT

/** Puts the hint below the first step that names a place in Settings. */
function hintInSteps(steps: readonly Step[]): Step[] {
  const first = steps.findIndex(isAboutSettings)
  return steps.map((step, index) => {
    if (index !== first) return step
    return typeof step === 'string'
      ? withHint(step)
      : { ...step, text: withHint(step.text) }
  })
}

/** Puts the hint into the only part that needs it. A title has no room, so its text gets the hint. */
function hintInWay(way: Way): Way {
  if (way.steps?.some(isAboutSettings))
    return { ...way, steps: hintInSteps(way.steps) }
  return { ...way, text: withHint(way.text ?? '') }
}

/**
 * Says how Settings opens, right below the first text of an article that names a place in it.
 *
 * A person cannot follow "Settings ▸ Updates" without knowing that. The article page calls it, so no
 * text has to repeat the keys. When several parts name such a place, the hint stands below the
 * answer, because a person reads only the part that fits.
 * @param article - The article as it is written.
 * @returns The article with the hint, or the same one when it needs none or says the keys itself.
 * @example withSettingsHint(updates).steps?.[0] // => 'Press **Check for updates** in **Settings ▸ Updates**. …\nTo open Settings, press [[⌘,]] in CoreLive.'
 */
export function withSettingsHint(article: Article): Article {
  const {
    answer,
    before,
    steps = [],
    ways = [],
    stuck = [],
    notes = [],
  } = article
  if (JSON.stringify(article).includes(SETTINGS_KEYS)) return article
  if (!isAboutSettings({ ...article, related: [], words: '' })) return article
  const parts = ways.filter(isAboutSettings)
  if (isAboutSettings(answer) || parts.length > 1)
    return { ...article, answer: withHint(answer) }
  if (before !== undefined && isAboutSettings(before))
    return { ...article, before: withHint(before) }
  if (steps.some(isAboutSettings))
    return { ...article, steps: hintInSteps(steps) }
  if (parts.length === 1)
    return {
      ...article,
      ways: ways.map((way) => (way === parts[0] ? hintInWay(way) : way)),
    }
  const trouble = stuck.find(isAboutSettings)
  if (trouble)
    return {
      ...article,
      stuck: stuck.map((each) =>
        each === trouble ? { ...each, text: withHint(each.text) } : each,
      ),
    }
  const first = notes.findIndex(isAboutSettings)
  return first < 0
    ? { ...article, answer: withHint(answer) }
    : {
        ...article,
        notes: notes.map((note, index) =>
          index === first ? withHint(note) : note,
        ),
      }
}
