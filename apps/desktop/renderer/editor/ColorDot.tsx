import { getColorDotClass } from '@corelive/live-editor/categoryColors'
import { cn } from '@corelive/live-editor/cn'

/** Shows the color of a category beside its name, as the Dashboard does.
 * @example <ColorDot color="blue" />
 */
export function ColorDot({ color }: { color: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'block size-2 shrink-0 rounded-full',
        getColorDotClass(color),
      )}
    />
  )
}
