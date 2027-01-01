import { CodeLine } from '../../_components/CodeLine'
import type { Step } from '../_content/types'

import { HelpPicture } from './HelpPicture'
import { InlineText } from './InlineText'

/**
 * Numbered things to do, in order. The numbers are also the ones in the picture beside them.
 *
 * Articles use it, and so does each way of an article that has steps of its own.
 * @param steps - The steps with their marks, and what to copy in each.
 * @example <Steps steps={['Press [[⌘,]].', { text: 'Paste this.', copy: [{ text: 'chrome://extensions' }] }]} />
 */
export function Steps({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="space-y-5">
      {steps.map((step, index) => (
        <li
          key={typeof step === 'string' ? step : step.text}
          className="grid grid-cols-[2.25rem_minmax(0,1fr)]"
        >
          <StepNumber>{index + 1}</StepNumber>
          <StepText step={step} />
        </li>
      ))}
    </ol>
  )
}

/** The round number of a step. The pictures have the same ones, so a screen reader skips it.
 * @example <StepNumber>1</StepNumber>
 */
export function StepNumber({ children }: { children: number }) {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 flex size-6 items-center justify-center rounded-full bg-primary type-small font-semibold text-primary-foreground tabular-nums"
    >
      {children}
    </span>
  )
}

/** What a step says, with the things to copy and the picture below it.
 * @example <StepText step={{ text: 'Paste this.', copy: [{ what: 'the address', text: 'chrome://extensions' }] }} />
 */
export function StepText({ step }: { step: Step }) {
  const {
    text,
    copy = [],
    picture,
  } = typeof step === 'string' ? { text: step } : step
  return (
    <div className="min-w-0 space-y-4">
      <p className="text-base leading-7 text-pretty">
        <InlineText text={text} />
      </p>
      {copy.map(({ label, what, text: copied }) => (
        <div key={copied}>
          {label && (
            <p className="type-body font-medium">
              <InlineText text={label} />
            </p>
          )}
          <CodeLine label={`Copy ${what}`}>{copied}</CodeLine>
        </div>
      ))}
      {picture && <HelpPicture name={picture} />}
    </div>
  )
}
