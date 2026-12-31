import { getColorDotClass } from '@corelive/live-editor/categoryColors'
import { cn } from '@corelive/live-editor/cn'

/** Shows the color of a category beside its name, as the Dashboard does.
 * @example <ColorDot color="blue" />
 */
export function ColorDot({ color }: { color: string | undefined }) {
  return (
    // As wide as an icon, so that names below each other start at one edge.
    <span
      aria-hidden="true"
      className="grid size-4 shrink-0 place-items-center"
    >
      <span className={cn('size-2 rounded-full', getColorDotClass(color))} />
    </span>
  )
}
