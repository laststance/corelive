import { Button } from '@corelive/live-editor/ui/button'
import { Label } from '@corelive/live-editor/ui/label'
import { Slider } from '@corelive/live-editor/ui/slider'
import { useId, type ReactNode } from 'react'

/**
 * One setting: its name and one sentence at the left, its control at the right.
 *
 * Every switch and button of Settings uses it, so all rows have the same shape. The sentence gets
 * the id `${id}-description`, and the control points to it with `aria-describedby`.
 * @param id - The id of the control, which the name belongs to.
 * @param children - The control.
 * @param note - What stands below the row, such as why a change did not hold.
 * @example <SettingRow id="pin" label="Keep on top" description="…"><Switch id="pin" /></SettingRow>
 */
export function SettingRow({
  id,
  label,
  description,
  children,
  note,
}: {
  id: string
  label: string
  description?: ReactNode
  children: ReactNode
  note?: ReactNode
}) {
  return (
    <div data-setting className="space-y-1">
      <div className="settings-action-row flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <Label htmlFor={id} className="settings-label">
            {label}
          </Label>
          {description && (
            <p
              id={`${id}-description`}
              className="type-small leading-5 text-muted-foreground"
            >
              {description}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">{children}</div>
      </div>
      {note}
    </div>
  )
}

/**
 * Brings one setting back to what a new person has. It stands beside the value of a setting that was changed.
 *
 * {@link SliderRow} and {@link EditorTextSettings} use it, so every reset looks the same and changes one thing.
 * @param label - The name of the setting.
 * @example <ResetButton label="Font size" onReset={() => setSize(16)} />
 */
export function ResetButton({
  label,
  onReset,
}: {
  label: string
  onReset: () => void
}) {
  return (
    <Button
      variant="link"
      size="sm"
      // It comes and goes while a slider is dragged, so it takes no height from its row.
      className="-my-2 h-auto p-0"
      aria-label={`Reset ${label}`}
      onClick={(event) => {
        const row = event.currentTarget.closest('[data-setting]')
        onReset()
        // The button goes away with its press.
        row
          ?.querySelector<HTMLElement>(
            '[role="slider"], [role="radio"], [data-shortcut-field]',
          )
          ?.focus()
      }}
    >
      Reset
    </Button>
  )
}

/**
 * A few settings that belong together, under a heading.
 *
 * {@link ElectronSettingsPage} divides each section with it, so nobody has to read a list of
 * fourteen controls. A line stands above each group but the first.
 * @example <SettingsGroup title="Window">{rows}</SettingsGroup>
 */
export function SettingsGroup({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="space-y-4 border-t border-border pt-5 first:border-t-0 first:pt-0"
    >
      <h3 id={id} className="type-small font-semibold text-muted-foreground">
        {title}
      </h3>
      {children}
    </div>
  )
}

/**
 * A setting with a scale: its name and its value above the slider, one sentence below it.
 *
 * The font size, the two times of a finished line and the opacity of LiveEditor use it.
 * @param valueText - The value in words, such as "0.5 seconds".
 * @param name - The name for a screen reader when the visible one needs its group to be clear.
 * @param standard - The value of a new person. Another value gets a button that goes back to it.
 * @param onCommit - Gets the last value when the thumb is released, for a value that main applies.
 * @example <SliderRow id="font-size" label="Font size" value={16} valueText="16px" min={12} max={24} step={1} onChange={setSize} />
 */
export function SliderRow({
  id,
  label,
  name,
  description,
  value,
  valueText,
  onChange,
  onCommit,
  standard,
  ...scale
}: {
  id: string
  label: string
  name?: string
  description?: string
  value: number
  valueText: string
  onChange: (value: number) => void
  onCommit?: (value: number) => void
  standard?: number
  min: number
  max: number
  step: number
  disabled?: boolean
}) {
  /** The slider has one thumb, so only the first value counts. */
  const first =
    (handle: ((value: number) => void) | undefined) =>
    ([next]: number[]): void => {
      if (next !== undefined) handle?.(next)
    }
  return (
    <div data-setting className="space-y-1">
      <div className="flex min-h-5 items-center justify-between gap-4">
        <Label htmlFor={id} className="settings-label">
          {label}
        </Label>
        <span className="flex items-center gap-2 type-small text-muted-foreground tabular-nums">
          {standard !== undefined && value !== standard && !scale.disabled && (
            <ResetButton
              label={label}
              onReset={() => {
                onChange(standard)
                onCommit?.(standard)
              }}
            />
          )}
          {valueText}
        </span>
      </div>
      <Slider
        id={id}
        aria-label={name ?? label}
        aria-describedby={description ? `${id}-description` : undefined}
        value={[value]}
        onValueChange={first(onChange)}
        onValueCommit={first(onCommit)}
        {...scale}
      />
      {description && (
        <p
          id={`${id}-description`}
          className="type-small leading-5 text-muted-foreground"
        >
          {description}
        </p>
      )}
    </div>
  )
}
