'use client'

import { readThemeChoice } from '@corelive/live-editor/themes/choice'
import { useTheme } from 'next-themes'
import type * as React from 'react'
import type { ToasterProps } from 'sonner'
import { Toaster as Sonner } from 'sonner'

function Toaster({ toastOptions, ...props }: ToasterProps) {
  const { theme } = useTheme()
  // Sonner accepts only 'light' | 'dark' | 'system', and the stored theme names a palette as well. Nothing stored
  // yet follows the device, as the page does.
  const sonnerTheme: ToasterProps['theme'] = readThemeChoice(theme).mode

  return (
    <Sonner
      theme={sonnerTheme}
      className="toaster group"
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
        } as React.CSSProperties
      }
      // The close ✕ is a per-toast opt-in (`closeButton: true`), but its aria-label
      // is a Toaster-level setting in sonner v2 (not a per-toast option), so it
      // lives here. Only the LiveEditor completion toast opts into the ✕ today, so
      // this label applies just to it (#109). A caller's own toastOptions win.
      toastOptions={{ closeButtonAriaLabel: 'Dismiss', ...toastOptions }}
      {...props}
    />
  )
}

export { Toaster }
