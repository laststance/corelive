'use client'

import {
  type LiveEditorOpacity,
  LIVE_EDITOR_OPACITY_MAX,
  LIVE_EDITOR_OPACITY_MIN,
  LIVE_EDITOR_OPACITY_STEP,
} from '@corelive/desktop-contract/live-editor-constants'
import {
  findMacShortcut,
  isAppShortcut,
} from '@corelive/desktop-contract/mac-shortcuts'
import { cn } from '@corelive/live-editor/cn'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { useMounted } from '@corelive/live-editor/hooks/use-mounted'
import { Button } from '@corelive/live-editor/ui/button'
import { Brain } from 'lucide-react'
import type React from 'react'
import { useId, useRef, useState } from 'react'

import { formatAcceleratorForDisplay } from '../formatAcceleratorForDisplay'

import { useShortcutCapture } from './hooks/useShortcutCapture'
import { KeybindingCaptureInput } from './KeybindingCaptureInput'
import { log } from './lib/log'
import { runNowAndOnWindowFocus } from './lib/runNowAndOnWindowFocus'
import { ResetButton, SettingRow, SliderRow } from './SettingRow'
import { SettingsStateCard } from './SettingsStateCard'

/**
 * @fileoverview LiveEditor Note settings panel for the Electron Settings page.
 *
 * Surfaces the per-device LiveEditor configuration that is persisted in
 * `electron-store` (`liveEditor.*`):
 *
 * - `opacity`   — frameless window opacity, 30%–100%
 * - `shortcut`  — global accelerator (empty string disables)
 *
 * The component is rendered inside the main Electron window's Settings page,
 * so it talks to the main process via `window.settingsAPI.liveEditor.*`. The
 * LiveEditor window itself uses its own preload (`window.liveEditorAPI`).
 *
 * @module components/electron/LiveEditorSettings
 */
interface LiveEditorSettingsProps {
  className?: string
  children?: (controls: {
    opacity: React.ReactNode
    shortcuts: React.ReactNode
    config: React.ReactNode
    /** False while both slots are empty, so that nobody is told to use a shortcut. */
    hasShortcut: boolean
  }) => React.ReactElement
}

/** Refuses keys that would do harm as a shortcut of LiveEditor, with the reason.
 * @param other - The accelerator of the other slot, or an empty string.
 * @example refuseShortcut('CommandOrControl+C', '') // => 'Every app needs ⌘C for itself. Choose other keys.'
 */
function refuseShortcut(accelerator: string, other: string): string | null {
  if (accelerator === '') return null
  if (accelerator === other)
    return 'The other shortcut has these keys already. Choose other keys.'
  const macShortcut = findMacShortcut(accelerator)
  if (macShortcut)
    return `macOS uses ${formatAcceleratorForDisplay(accelerator, 'darwin')} for ${macShortcut}. Choose other keys.`
  return isAppShortcut(accelerator)
    ? `Every app needs ${formatAcceleratorForDisplay(accelerator, 'darwin')} for itself. Choose other keys.`
    : null
}

/** The shortcut of a new Mac, which main has in its first settings too. */
const STANDARD_SHORTCUT = 'Alt+Space'

/**
 * Reads the LiveEditor capability group from the Settings preload.
 * @returns The group, or undefined when the preload is absent (unit tests, older preloads).
 * @example getLiveEditorSettingsAPI()?.getOpacity()
 */
const getLiveEditorSettingsAPI = ():
  NonNullable<Window['settingsAPI']>['liveEditor'] | undefined =>
  typeof window === 'undefined' ? undefined : window.settingsAPI?.liveEditor

/**
 * LiveEditor Note settings card.
 *
 * Reads initial state from the main process on mount and pushes each change
 * back via IPC. The Settings UI updates optimistically — on IPC failure the
 * local state stays put (the main-side persistence is the source of truth, so
 * the next render after a failure stays consistent).
 *
 * @returns Settings card with the opacity slider and shortcut inputs. Renders a
 *   short fallback in non-Electron environments.
 *
 * @example
 * <LiveEditorSettings />
 */
export const LiveEditorSettings = function LiveEditorSettings({
  className,
  children,
}: LiveEditorSettingsProps): React.ReactElement {
  const opacityId = useId()
  const shortcutId = useId()
  const secondaryShortcutId = useId()
  const configId = useId()

  const [isReady, setIsReady] = useState(false)
  // True after the first client-side render. Until then we render the same
  // "Loading" markup the server emitted so React doesn't see a mismatch
  // between SSR (no `window`) and the first client paint (where `window` may
  // exist without `electronAPI` in non-Electron browsers). Uses
  // useSyncExternalStore under the hood for tear-free SSR semantics.
  const hasMounted = useMounted()
  const [opacity, setOpacity] = useState<LiveEditorOpacity>(1.0)
  const [errors, setErrors] = useState<
    Record<'opacity' | 'shortcuts' | 'secondShortcut' | 'config', string | null>
  >({ opacity: null, shortcuts: null, secondShortcut: null, config: null })
  const setError = (source: keyof typeof errors, text: string | null): void => {
    setErrors((current) => ({ ...current, [source]: text }))
  }
  /** The thumb is held. A change from elsewhere must not take it away under the pointer. */
  const isDraggingOpacity = useRef(false)
  // Last successfully persisted opacity — a rollback target so we don't restore
  // the in-flight optimistic value (held in `opacity`) while the IPC call pends.
  const lastGoodOpacityRef = useRef<LiveEditorOpacity>(1.0)
  // Saves currently awaiting the main process, per control group. A focus
  // re-read skips a group while its save is in flight so it cannot clobber the
  // optimistic value the visitor just chose.
  const opacitySavesInFlightRef = useRef(0)
  const shortcutSavesInFlightRef = useRef(0)
  // Shortcut capture (optimistic set + conflict rollback) via the shared hook;
  // persists over the `liveEditor` bridge.
  const {
    shortcut,
    setLoadedShortcut,
    capture: handleShortcutCapture,
  } = useShortcutCapture({
    persist: async (accelerator) => {
      shortcutSavesInFlightRef.current += 1
      try {
        return await (getLiveEditorSettingsAPI()?.setShortcut(accelerator) ??
          Promise.resolve(undefined))
      } finally {
        shortcutSavesInFlightRef.current -= 1
      }
    },
    refuse: (accelerator) => refuseShortcut(accelerator, secondaryShortcut),
    onError: (text) => setError('shortcuts', text),
  })
  // Second, equally-live key for the same toggle. `setShortcutSecondary` is
  // optional on the bridge (an installed app's preload is frozen while this web
  // bundle updates), so the optional call resolves `undefined` on an old preload
  // and the hook simply reverts instead of throwing.
  const {
    shortcut: secondaryShortcut,
    setLoadedShortcut: setLoadedSecondaryShortcut,
    capture: handleSecondaryShortcutCapture,
  } = useShortcutCapture({
    persist: async (accelerator) => {
      shortcutSavesInFlightRef.current += 1
      try {
        return await (getLiveEditorSettingsAPI()?.setShortcutSecondary?.(
          accelerator,
        ) ?? Promise.resolve(undefined))
      } finally {
        shortcutSavesInFlightRef.current -= 1
      }
    },
    refuse: (accelerator) => refuseShortcut(accelerator, shortcut),
    onError: (text) => setError('secondShortcut', text),
  })

  // Reload native values on mount and whenever this window regains focus (the
  // Settings popover hides on blur and persists, so another surface may have
  // saved meanwhile). Saves from this window update the controls directly.
  // The non-Electron branch is rendered via the early-return below, so it
  // never observes `isReady`; we only flip it after the IPC fetch resolves.
  useCycleEffect(() => {
    const api =
      typeof window === 'undefined' ? undefined : getLiveEditorSettingsAPI()
    // Guard on the METHODS, not just the namespace: an outdated desktop preload
    // can expose `liveEditor` without the settings getters. A missing method
    // in this Promise.all throws synchronously inside
    // the effect and bubbles to global-error, so bail out and let the
    // fallback card render instead.
    if (
      typeof api?.getOpacity !== 'function' ||
      typeof api?.getShortcut !== 'function'
    )
      return

    const load = async (isStale: () => boolean): Promise<unknown> =>
      // Load failures belong beside their controls, even when another group loads successfully.
      Promise.all([
        api
          .getOpacity()
          .then((op) => {
            if (
              isStale() ||
              isDraggingOpacity.current ||
              opacitySavesInFlightRef.current > 0
            )
              return
            setOpacity(op)
            lastGoodOpacityRef.current = op
            setError('opacity', null)
          })
          .catch((loadError: unknown) => {
            log.error('Failed to load LiveEditor opacity:', loadError)
            if (!isStale())
              setError(
                'opacity',
                'Could not read the opacity. Close Settings and open it again.',
              )
          }),
        Promise.all([
          api.getShortcut(),
          // Older preloads lack the second slot, so keep its capture box hidden.
          api.getShortcutSecondary?.() ?? '',
        ])
          .then(([sc, secondarySc]) => {
            if (isStale() || shortcutSavesInFlightRef.current > 0) return
            setLoadedShortcut(sc)
            setLoadedSecondaryShortcut(secondarySc)
            setError('shortcuts', null)
            setError('secondShortcut', null)
          })
          .catch((loadError: unknown) => {
            log.error('Failed to load LiveEditor shortcuts:', loadError)
            if (!isStale())
              setError(
                'shortcuts',
                'Could not read the shortcuts. Close Settings and open it again.',
              )
          }),
      ]).finally(() => {
        if (!isStale()) setIsReady(true)
      })

    return runNowAndOnWindowFocus((isStale) => {
      void load(isStale)
    })
  }, [])

  const handleOpacityCommit = async (next: number): Promise<void> => {
    setError('opacity', null)
    isDraggingOpacity.current = false
    opacitySavesInFlightRef.current += 1
    try {
      const applied = await getLiveEditorSettingsAPI()?.setOpacity(next)
      const persisted = typeof applied === 'number' ? applied : next
      setOpacity(persisted)
      lastGoodOpacityRef.current = persisted
    } catch (err) {
      log.error('Failed to update LiveEditor opacity:', err)
      // Roll back to the last value the main process confirmed, not the
      // in-flight optimistic value held in `opacity` state.
      setOpacity(lastGoodOpacityRef.current)
      setError('opacity', 'Could not change the opacity. Please try again.')
    } finally {
      opacitySavesInFlightRef.current -= 1
    }
  }

  const handleOpenConfigFile = async (): Promise<void> => {
    setError('config', null)
    try {
      const opened = await window.settingsAPI?.config?.open()
      if (!opened) {
        setError('config', 'Could not open the file. Please try again.')
      }
    } catch (err) {
      log.error('Failed to open config file:', err)
      setError('config', 'Could not open the file. Please try again.')
    }
  }

  const renderUnavailable = (message: React.ReactNode): React.ReactElement =>
    children ? (
      children({
        opacity: message,
        shortcuts: null,
        config: null,
        hasShortcut: true,
      })
    ) : (
      <>{message}</>
    )

  // Defer the non-Electron fallback until after hydration so server and
  // first client render produce the same markup. Until `hasMounted` is
  // true we keep rendering the "Loading" branch below.
  if (hasMounted && !getLiveEditorSettingsAPI()) {
    return renderUnavailable(
      <SettingsStateCard
        icon={Brain}
        title="LiveEditor Note"
        description="LiveEditor Note is only available in the desktop application."
        className={className}
      />,
    )
  }

  // Outdated desktop app: the `liveEditor` bridge exists but predates the settings
  // getters. Invite an update instead of crashing the page.
  if (
    hasMounted &&
    (typeof getLiveEditorSettingsAPI()?.getOpacity !== 'function' ||
      typeof getLiveEditorSettingsAPI()?.getShortcut !== 'function')
  ) {
    return renderUnavailable(
      <SettingsStateCard
        icon={Brain}
        title="LiveEditor Note"
        description="Update CoreLive to the latest version to manage LiveEditor Note."
        className={className}
      />,
    )
  }

  if (!isReady) {
    return renderUnavailable(
      <SettingsStateCard
        icon={Brain}
        title="LiveEditor Note"
        description="Loading LiveEditor settings…"
        className={className}
      />,
    )
  }

  // Second-slot support arrived after the first three getters, so an installed
  // app running an older preload gets the single box it can actually persist.
  const canBindSecondShortcut =
    typeof getLiveEditorSettingsAPI()?.setShortcutSecondary === 'function'
  const errorFor = (source: keyof typeof errors): React.ReactNode =>
    errors[source] && (
      <p role="alert" className="type-small text-destructive">
        {errors[source]}
      </p>
    )

  const controls = {
    hasShortcut: shortcut !== '' || secondaryShortcut !== '',
    opacity: (
      <>
        <SliderRow
          id={opacityId}
          label="Window opacity"
          name="LiveEditor window opacity"
          value={opacity}
          standard={LIVE_EDITOR_OPACITY_MAX}
          valueText={`${Math.round(opacity * 100)}%`}
          description={`Below 100% you can see through LiveEditor. ${Math.round(LIVE_EDITOR_OPACITY_MIN * 100)}% is the lowest, so that you still find it.`}
          min={LIVE_EDITOR_OPACITY_MIN}
          max={LIVE_EDITOR_OPACITY_MAX}
          step={LIVE_EDITOR_OPACITY_STEP}
          onChange={(next) => {
            isDraggingOpacity.current = true
            setOpacity(next)
          }}
          onCommit={(next) => void handleOpacityCommit(next)}
        />
        {errorFor('opacity')}
      </>
    ),
    shortcuts: (
      <>
        <SettingRow
          id={shortcutId}
          label="Shortcut"
          description="Works in every app."
          note={errorFor('shortcuts')}
        >
          {shortcut !== STANDARD_SHORTCUT && (
            <ResetButton
              label="Shortcut"
              onReset={() => {
                setError('secondShortcut', null)
                void handleShortcutCapture(STANDARD_SHORTCUT)
              }}
            />
          )}
          <KeybindingCaptureInput
            id={shortcutId}
            value={shortcut}
            ariaLabel="Shortcut"
            onStart={() => setError('shortcuts', null)}
            ariaDescribedBy={`${shortcutId}-description`}
            onChange={async (accelerator) => {
              // Its reason can be gone with this change.
              setError('secondShortcut', null)
              return handleShortcutCapture(accelerator)
            }}
          />
        </SettingRow>
        {canBindSecondShortcut && (
          <SettingRow
            id={secondaryShortcutId}
            label="Second shortcut"
            description="Another key for the same window, if you want one."
            note={errorFor('secondShortcut')}
          >
            <KeybindingCaptureInput
              id={secondaryShortcutId}
              value={secondaryShortcut}
              ariaLabel="Second shortcut"
              onStart={() => setError('secondShortcut', null)}
              ariaDescribedBy={`${secondaryShortcutId}-description`}
              onChange={async (accelerator) => {
                setError('shortcuts', null)
                return handleSecondaryShortcutCapture(accelerator)
              }}
            />
          </SettingRow>
        )}
        <p className="type-small leading-5 text-muted-foreground">
          Click a button, then press the keys. One key alone works too, such as
          the right ⌥. Press delete to remove the shortcut, or esc to leave it
          as it is.
        </p>
      </>
    ),
    config: (
      <SettingRow
        id={configId}
        label="Settings file"
        description="Holds the settings of the windows and shortcuts, for changes by hand."
        note={errorFor('config')}
      >
        <Button
          id={configId}
          variant="outline"
          size="sm"
          aria-label="Open config.json"
          onClick={handleOpenConfigFile}
        >
          Open config.json
        </Button>
      </SettingRow>
    ),
  }
  return children ? (
    children(controls)
  ) : (
    <div className={cn('space-y-6', className)}>
      {controls.opacity}
      {controls.shortcuts}
      {controls.config}
    </div>
  )
}
