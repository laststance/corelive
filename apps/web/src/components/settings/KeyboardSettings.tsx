'use client'

import { useId } from 'react'

import { openHelp } from '@/app/(account)/(main)/_components/PageHelp'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useIsCoarsePointer } from '@/hooks/useIsCoarsePointer'
import { setSingleKeysOn, useSingleKeysOn } from '@/lib/singleKeys'

import { SettingsRow } from './SettingsRow'
import { SettingsSection } from './SettingsSection'

/**
 * Turns the keys that are one letter or sign on or off. Help has the list of all keys.
 * The Settings page renders it.
 * @example <KeyboardSettings />
 */
export function KeyboardSettings() {
  const areSingleKeysOn = useSingleKeysOn()
  const isTouch = useIsCoarsePointer()
  const switchId = useId()
  const hintId = useId()

  // A phone has no keys to press.
  if (isTouch) return null
  return (
    <SettingsSection
      id="keyboard"
      title="Keyboard"
      description="The keys of this website, in this browser."
    >
      <SettingsRow
        title={
          <Label htmlFor={switchId} className="settings-label">
            Single keys
          </Label>
        }
        description={
          <p id={hintId}>
            <Kbd>?</Kbd> opens Help on every page. On the Dashboard,{' '}
            <Kbd>/</Kbd> searches, and <Kbd>J</Kbd> and <Kbd>K</Kbd> change the
            day. Turn them off if you dictate to your computer.
          </p>
        }
      >
        <Switch
          id={switchId}
          aria-describedby={hintId}
          checked={areSingleKeysOn}
          onCheckedChange={setSingleKeysOn}
          className="relative after:absolute after:left-1/2 after:top-1/2 after:size-11 after:-translate-x-1/2 after:-translate-y-1/2"
        />
      </SettingsRow>
      <SettingsRow
        className="pb-0"
        title={<h3 className="settings-label">All keys</h3>}
        description="The list opens in Help."
      >
        <Button
          type="button"
          variant="outline"
          onClick={() => openHelp('keys')}
        >
          Show all keys
        </Button>
      </SettingsRow>
    </SettingsSection>
  )
}
