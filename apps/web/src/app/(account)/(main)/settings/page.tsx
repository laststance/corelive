import '@corelive/live-editor/styles/settings.css'

import type { Metadata } from 'next'
import type * as React from 'react'

/**
 * Settings Page
 *
 * Theme, account and keys of the website, inside the shared sidebar shell.
 * CoreLive for Mac has its own Settings window; the last section says so.
 *
 * @module app/(account)/(main)/settings/page
 */
import { PageHeader } from '@/app/(account)/(main)/_components/PageHeader'
import { HelpTopic } from '@/app/(account)/(main)/_components/PageHelp'
import { PAGE_WIDTH_CLASS } from '@/app/(account)/(main)/_components/pageWidth'
import { AccountSettings } from '@/components/settings/AccountSettings'
import { AppearanceSettings } from '@/components/settings/AppearanceSettings'
import { KeyboardSettings } from '@/components/settings/KeyboardSettings'
import { MacSettings } from '@/components/settings/MacSettings'
import { Kbd } from '@/components/ui/kbd'

export const metadata: Metadata = {
  title: 'Settings',
  description: 'Theme, account and keys of CoreLive Dashboard.',
}

/**
 * Settings page component.
 *
 * @returns The four sections of the page
 */
const SettingsPage = function SettingsPage(): React.ReactNode {
  return (
    <>
      <PageHeader
        title="Settings"
        helpAbout="settings"
        help={
          <>
            <HelpTopic question="Where are the settings of LiveEditor?">
              On your Mac. Open CoreLive and press <Kbd>⌘</Kbd> <Kbd>,</Kbd>.
              This page changes only the website.
            </HelpTopic>
            <HelpTopic question="How does the website follow light and dark?">
              Choose System. Every palette has a light and a dark version, and
              it changes with your device.
            </HelpTopic>
            <HelpTopic question="How do I change my password or my address?">
              Press Manage account.
            </HelpTopic>
            <HelpTopic question="Can I take my finished lines with me?">
              Yes. Download as text gives you one file with all of them.
            </HelpTopic>
            <HelpTopic question="How do I add a second Mac?">
              Install CoreLive there, open Settings ▸ Account, sign in with the
              same account, and press Connect this Mac.
            </HelpTopic>
            <HelpTopic question="What happens when I delete the account?">
              This website forgets your finished lines, your categories and
              everything else in the account at once. Nobody can bring them
              back. Your Macs keep what is on them.
            </HelpTopic>
          </>
        }
      />
      <div className={PAGE_WIDTH_CLASS}>
        <AppearanceSettings />
        <AccountSettings />
        <KeyboardSettings />
        <MacSettings />
      </div>
    </>
  )
}

export default SettingsPage
