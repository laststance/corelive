import type * as React from 'react'

import { DRAG_REGION_STYLE } from '../editor/dragRegion'

import {
  useSettingsSectionSelected,
  type SettingsSectionName,
} from './SettingsNavigation'

/** Gives each section heading a stable accessible name target.
 * @example slugifySectionId('LiveEditor') // 'settings-section-liveeditor'
 */
function slugifySectionId(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `settings-section-${slug}`
}

/**
 * Keeps a Settings pane mounted while the menu shows another section, preserving pending edits.
 * Its heading labels the region and receives focus when returning from Sync details. A
 * narrow window shows the name in the menu only.
 *
 * @example
 * <SettingsSection label="Application" about="How CoreLive starts.">{controls}</SettingsSection>
 */
export const SettingsSection = function SettingsSection({
  label,
  about,
  children,
  id,
  headingRef,
}: {
  label: SettingsSectionName
  /** One plain sentence for somebody who does not know what the name means. */
  about?: string
  children: React.ReactNode
  id?: string
  /** Lets a caller move focus to the heading (DA14: focus returns to the Account heading). */
  headingRef?: React.Ref<HTMLHeadingElement>
}): React.ReactNode {
  const selected = useSettingsSectionSelected(label)
  const headingId = id ?? slugifySectionId(label)
  return (
    <section
      hidden={!selected}
      aria-labelledby={headingId}
      className="settings-section text-sm"
    >
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        style={DRAG_REGION_STYLE}
        // In a narrow window the menu above shows this name already.
        className="sr-only rounded text-lg font-semibold outline-none focus:not-sr-only focus-visible:ring-2 focus-visible:ring-ring min-[520px]:not-sr-only"
      >
        {label}
      </h2>
      {about && (
        <p className="type-small leading-5 text-muted-foreground min-[520px]:pt-1">
          {about}
        </p>
      )}
      <div className="space-y-6 pt-4">{children}</div>
    </section>
  )
}
