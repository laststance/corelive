import '@corelive/live-editor/styles/settings.css'

import type { Metadata } from 'next'
import type * as React from 'react'

/**
 * Settings Page
 *
 * The Dashboard settings page controls Appearance inside the shared sidebar shell.
 * CoreLive for Mac has its own Settings window.
 *
 * @module app/(main)/settings/page
 */
import { PageHeader } from '@/app/(main)/_components/PageHeader'
import { AppearanceSettings } from '@/components/settings/AppearanceSettings'

export const metadata: Metadata = {
  title: 'Settings',
  description: 'Customize the appearance of CoreLive Dashboard.',
}

/**
 * Settings page component.
 *
 * @returns Settings page with the Appearance section
 */
const SettingsPage = function SettingsPage(): React.ReactNode {
  return (
    <>
      <PageHeader title="Settings" />
      {/* Same left edge as the page title: 16px gutter plus its 25px inset. */}
      <div className="max-w-2xl space-y-12 py-6 pl-[41px] pr-4">
        <AppearanceSettings />
      </div>
    </>
  )
}

export default SettingsPage
