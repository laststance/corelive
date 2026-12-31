import { getSkillWarmthColor } from '../lib/getSkillWarmthColor'

/** The steps of {@link getSkillWarmthColor}, by the first number that has the color. */
const STEPS = [
  { from: 0, label: '0' },
  { from: 1, label: '1–14' },
  { from: 15, label: '15–29' },
  { from: 30, label: '30–49' },
  { from: 50, label: '50+' },
] as const

/** Says what the colors of the circles mean. {@link SkillTreeView} shows it below the tree.
 * @example <SkillColorKey />
 */
export function SkillColorKey() {
  return (
    <div className="type-small flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
      <p id="skill-color-key">Finished lines in a skill</p>
      <ul
        aria-labelledby="skill-color-key"
        className="flex flex-wrap items-center gap-x-4 gap-y-2 tabular-nums"
      >
        {STEPS.map(({ from, label }) => (
          <li key={from} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="border-foreground/60 size-3.5 rounded-full border-2 contrast-more:border-foreground"
              style={{ backgroundColor: getSkillWarmthColor(from) }}
            />
            {label}
          </li>
        ))}
      </ul>
    </div>
  )
}
