import type { ReactNode } from 'react'

/**
 * One part of the Settings page: its name and what it is for on the left, its controls on the right.
 * On a narrow screen the controls stand below.
 * @param id - Part of the heading's element id.
 * @param title - Name of the section.
 * @param description - What it changes, in one or two sentences.
 * @example <SettingsSection id="keyboard" title="Keyboard" description="…">…</SettingsSection>
 */
export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string
  title: string
  description: ReactNode
  children: ReactNode
}) {
  const headingId = `settings-section-${id}`
  return (
    <section
      aria-labelledby={headingId}
      className="grid gap-x-16 gap-y-6 border-t py-8 first:border-t-0 first:pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
    >
      <div className="space-y-2">
        <h2 id={headingId} className="type-h3">
          {title}
        </h2>
        <p className="type-small max-w-prose leading-5 text-muted-foreground">
          {description}
        </p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}
