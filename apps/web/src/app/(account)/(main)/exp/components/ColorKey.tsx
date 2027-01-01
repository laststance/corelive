import { EXP_STEPS } from '../lib/expColor'

/** Says what the colors of the circles mean. {@link ExpView} shows it below them.
 * @example <ColorKey />
 */
export function ColorKey() {
  return (
    <div className="type-small flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
      <p id="exp-color-key">
        Finished lines of all years, in a category and its subcategories
      </p>
      <ul
        aria-labelledby="exp-color-key"
        className="flex flex-wrap items-center gap-x-4 gap-y-2 tabular-nums"
      >
        {EXP_STEPS.map(({ color, label }) => (
          <li key={label} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="border-foreground/60 size-3.5 rounded-full border-2 contrast-more:border-foreground"
              style={{ backgroundColor: color }}
            />
            {label}
          </li>
        ))}
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="border-foreground/60 size-3.5 rounded-full border-2 outline-2 outline-offset-1 outline-foreground"
          />
          with a line from today
        </li>
      </ul>
    </div>
  )
}
