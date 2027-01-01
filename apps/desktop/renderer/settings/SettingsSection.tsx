import { ArrowUpRight } from 'lucide-react'
import type * as React from 'react'

import { DRAG_REGION_STYLE } from '../editor/dragRegion'

import {
  SECTIONS,
  type SettingId,
  type SettingsSectionName,
} from './settingsIndex'
import { openHelp, useSettingsSectionSelected } from './SettingsNavigation'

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
 * narrow window shows the name in the menu only. Its sentence ends with a link to its help article.
 *
 * @example
 * <SettingsSection label="General" about="How CoreLive starts.">{controls}</SettingsSection>
 */
export const SettingsSection = function SettingsSection({
  label,
  about,
  children,
  setting,
  headingRef,
}: {
  label: SettingsSectionName
  /** One plain sentence for somebody who does not know what the name means. */
  about: string
  children: React.ReactNode
  /** The setting that the whole section is about, for the search. */
  setting?: SettingId
  /** Lets a caller move focus to the heading, as Account does after the login window closes. */
  headingRef?: React.Ref<HTMLHeadingElement>
}): React.ReactNode {
  const selected = useSettingsSectionSelected(label)
  const headingId = slugifySectionId(label)
  const article = SECTIONS.find(({ name }) => name === label)?.article ?? null
  return (
    <section
      hidden={!selected}
      aria-labelledby={headingId}
      data-setting={setting}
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
      <p className="type-small leading-5 text-pretty text-muted-foreground min-[520px]:pt-1">
        {about}{' '}
        <button
          type="button"
          data-inline
          aria-label={`Read more about ${label} in the help`}
          title="Opens in your browser"
          className="inline-flex cursor-pointer items-center gap-0.5 rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => openHelp(article)}
        >
          Read more
          <ArrowUpRight aria-hidden="true" className="size-3" />
        </button>
      </p>
      <div className="space-y-6 pt-4">{children}</div>
    </section>
  )
}
