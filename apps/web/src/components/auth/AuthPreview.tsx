import { Check } from 'lucide-react'

import { getColorDotClass } from '@/lib/category-colors'
import { HEATMAP_LEVEL_TOKENS } from '@/lib/heatmap-intensity'
import type { CategoryColor } from '@/server/schemas/category'

/** A made-up evening. */
const LINES: {
  title: string
  category: string
  color: CategoryColor
  time: string
}[] = [
  {
    title: 'Send the draft to Mika',
    category: 'Work',
    color: 'violet',
    time: '17:20',
  },
  {
    title: 'Fix the light in the hall',
    category: 'Home',
    color: 'green',
    time: '14:05',
  },
  {
    title: 'Read 20 pages',
    category: 'Reading',
    color: 'orange',
    time: '10:42',
  },
]

/** Levels of 26 weeks, a week after the other: one letter for each day, from `a` for level 0 to `e` for level 4. */
const WEEKS =
  'abcabdb bcacbae cabdbca abcbdac dbcacba baedbca cbabdcb acbdbae bdcacbc dbacbea abcbdcb cdbacbd bcaebca dbcbadb acbdcbc bdcabeb cbdbcad dabcbdc bcedbca cbdacbd dbcbeac bcadcbd cdbebca dbcbdce cbdcebd dcedbec'.split(
    ' ',
  )

/**
 * Shows what is behind the sign-in: the lines of an evening, and the days that they color.
 * It is a drawing with made-up lines and nothing to press. {@link AuthFrame} puts it beside the form.
 * @example <AuthPreview />
 */
export function AuthPreview() {
  return (
    <figure className="w-full max-w-xl">
      <div
        aria-hidden="true"
        className="space-y-6 rounded-xl border bg-card p-6 text-card-foreground"
      >
        <div>
          <p className="type-small text-muted-foreground">Today</p>
          <p className="mt-1 text-base font-medium">3 finished lines</p>
          <ul className="mt-3 divide-y border-t">
            {LINES.map(({ title, category, color, time }) => (
              <li
                key={title}
                className="type-body flex items-center gap-3 py-2.5"
              >
                <Check className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{title}</span>
                <span className="type-small flex items-center gap-1.5 text-muted-foreground">
                  <span
                    className={`size-2 rounded-full ${getColorDotClass(color)}`}
                  />
                  {category}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {time}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex gap-1">
          {WEEKS.map((week, index) => (
            // The weeks never change their order.
            <div key={index} className="grid flex-1 gap-1">
              {/* A drawing: the days never change their order either. */}
              {week.split('').map((letter, day) => (
                <span
                  key={day}
                  className="aspect-square rounded-[3px]"
                  style={{
                    backgroundColor:
                      HEATMAP_LEVEL_TOKENS['abcde'.indexOf(letter)],
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <figcaption className="type-small mt-3 text-muted-foreground">
        An example. Each finished line gives its day more color.
      </figcaption>
    </figure>
  )
}
