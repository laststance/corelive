import { cn } from '@corelive/live-editor/cn'
import { Button } from '@corelive/live-editor/ui/button'
import { Label } from '@corelive/live-editor/ui/label'
import { Slider } from '@corelive/live-editor/ui/slider'
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@corelive/live-editor/ui/toggle-group'
import { useId, useRef, type ReactNode } from 'react'

import type { SettingId, SettingName } from './settingsIndex'

interface SettingRowProps<Id extends SettingId> {
  /** The id of the setting and of its control, which the name belongs to. */
  id: Id
  label: SettingName<Id>
  description?: ReactNode
  /** The control. */
  children: ReactNode
  /** What stands below the row, such as why a change did not hold. */
  note?: ReactNode
  /** Brings back what a new person has. It is there only while the setting is changed. */
  onReset?: (() => void) | undefined
  /** Gives the control the column of 240px that all wide controls share, so that they stand in one line. */
  isWide?: boolean
}

/**
 * One setting: its name and one sentence at the left, its control at the right.
 *
 * Every setting of the window uses it, so all rows have the same shape. The sentence gets
 * the id `${id}-description`, and the control points to it with `aria-describedby`.
 * The search finds the row by its id ({@link showSetting}).
 * @example <SettingRow id="keep-on-top" label="Keep on top" description="…"><Switch id="keep-on-top" /></SettingRow>
 */
export function SettingRow<Id extends SettingId>({
  id,
  label,
  description,
  children,
  note,
  onReset,
  isWide = false,
}: SettingRowProps<Id>) {
  return (
    <div data-setting={id} className="space-y-1">
      <div
        data-wide={isWide || undefined}
        className="settings-action-row flex items-center justify-between gap-4 data-wide:items-start data-wide:gap-6"
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-baseline gap-2">
            <Label htmlFor={id} className="settings-label">
              {label}
            </Label>
            {onReset && <ResetButton label={label} onReset={onReset} />}
          </div>
          {description && (
            <p
              id={`${id}-description`}
              className="type-small leading-5 text-pretty text-muted-foreground"
            >
              {description}
            </p>
          )}
        </div>
        <div
          className={
            isWide
              ? 'settings-wide-control w-60 shrink-0'
              : 'flex shrink-0 items-center gap-3'
          }
        >
          {children}
        </div>
      </div>
      {note}
    </div>
  )
}

/**
 * Brings one setting back to what a new person has. It stands beside the name of a setting that was changed.
 *
 * {@link SettingRow} shows it, so every reset looks the same and changes one thing.
 * @param label - The name of the setting.
 * @example <ResetButton label="Font size" onReset={() => setSize(16)} />
 */
function ResetButton({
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
      data-reset
      // It comes and goes while a slider is dragged, so it takes no height from its row.
      className="-my-2 h-auto p-0 text-muted-foreground underline"
      aria-label={`Reset ${label}`}
      onClick={(event) => {
        const row = event.currentTarget.closest('[data-setting]')
        onReset()
        // The button goes away with its press. By then the row shows which choice it went back to.
        requestAnimationFrame(() =>
          row
            ?.querySelector<HTMLElement>(
              '[role="slider"], [role="radio"][aria-checked="true"], [data-shortcut-field]',
            )
            ?.focus(),
        )
      }}
    >
      Reset
    </Button>
  )
}

/**
 * A few settings that belong together, under a heading.
 *
 * {@link ElectronSettingsPage} divides a long section with it. A line stands above each group but the first.
 * @param setting - The setting that the whole group is about, for the search.
 * @example <SettingsGroup title="Window">{rows}</SettingsGroup>
 */
export function SettingsGroup({
  title,
  setting,
  children,
}: {
  title: string
  setting?: SettingId
  children: ReactNode
}) {
  const id = useId()
  return (
    <div
      role="group"
      aria-labelledby={id}
      data-setting={setting}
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
 * A setting with a scale: the slider and its value in the column of the wide controls.
 *
 * The font size, the times of a finished line and the opacity of LiveEditor use it.
 * @param valueText - The value in words, such as "0.5 seconds". A screen reader says it too.
 * @param widestText - The longest of these texts. Its room is always kept, so the thumb stays under the pointer.
 * @param name - The name for a screen reader when the visible one needs its group to be clear.
 * @param standard - The value of a new person. Another value gets a button that goes back to it.
 * @param onCommit - Gets the last value when the thumb is released, for a value that main applies.
 * @example <SliderRow id="live-editor-font-size" label="Font size" value={16} valueText="16px" widestText="24px" min={12} max={24} step={1} onChange={setSize} />
 */
export function SliderRow<Id extends SettingId>({
  id,
  label,
  name,
  description,
  note,
  value,
  valueText,
  widestText,
  onChange,
  onCommit,
  standard,
  ...scale
}: Pick<SettingRowProps<Id>, 'id' | 'label' | 'note'> & {
  name?: string
  description: string
  value: number
  valueText: string
  widestText: string
  onChange: (value: number) => void
  onCommit?: (value: number) => void
  standard: number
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
  const reset = (): void => {
    onChange(standard)
    onCommit?.(standard)
  }
  return (
    <SettingRow
      id={id}
      label={label}
      description={description}
      note={note}
      isWide
      onReset={value !== standard && !scale.disabled ? reset : undefined}
    >
      <div className="flex items-center gap-3">
        <Slider
          id={id}
          aria-label={name ?? label}
          aria-describedby={`${id}-description`}
          aria-valuetext={valueText}
          value={[value]}
          onValueChange={first(onChange)}
          onValueCommit={first(onCommit)}
          className="min-w-0 flex-1"
          {...scale}
        />
        <span className="grid shrink-0 text-right type-small whitespace-nowrap text-muted-foreground tabular-nums">
          <span className="col-start-1 row-start-1">{valueText}</span>
          <span aria-hidden="true" className="invisible h-0">
            {widestText}
          </span>
        </span>
      </div>
    </SettingRow>
  )
}

/**
 * Two or three choices beside each other, for Mode and Font.
 *
 * An arrow key chooses, as in every other radio group.
 * @example <SegmentedChoice label="Mode" value="dark" options={MODES} onChoose={setMode} />
 */
export function SegmentedChoice({
  label,
  describedBy,
  value,
  options,
  onChoose,
}: {
  label: string
  /** The id of the sentence below the name. */
  describedBy: string
  value: string
  options: readonly { value: string; label: string; className?: string }[]
  onChoose: (value: string) => void
}) {
  /** True while an arrow key moves the focus through the choices. */
  const followsFocus = useRef(false)
  const choose = (next: string): void => {
    // A press on the choice that is on already sends an empty value, which changes nothing.
    if (next !== '') onChoose(next)
  }
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      aria-describedby={describedBy}
      value={value}
      onValueChange={choose}
      onKeyDown={({ key }) => {
        followsFocus.current = key.startsWith('Arrow')
      }}
      onKeyUp={() => {
        followsFocus.current = false
      }}
      className="w-full"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          onFocus={() => {
            if (followsFocus.current) choose(option.value)
          }}
          className={cn('min-w-0 flex-auto px-2 text-[13px]', option.className)}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
