import type {
  AppPlace,
  AppPlaceAPI,
} from '@corelive/desktop-contract/app-place'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { cn } from '@corelive/live-editor/cn'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Button } from '@corelive/live-editor/ui/button'
import { useState, type ReactNode } from 'react'

import type { DurableEditorStore } from './editor/DurableEditorStore'

/** Reads where the app runs, and follows what main sends while it moves.
 * @returns The place, or null until main has answered.
 * @example const place = useAppPlace(api)
 */
function useAppPlace(api: AppPlaceAPI): AppPlace | null {
  const [place, setPlace] = useState<AppPlace | null>(null)
  useCycleEffect(() => {
    let alive = true
    const stop = api.onChanged(setPlace)
    void api
      .read()
      // A change that came first is newer than this answer.
      .then((answer) => alive && setPlace((current) => current ?? answer))
      // Without an answer nothing is offered, and writing goes on.
      .catch(() => undefined)
    return (): void => {
      alive = false
      stop()
    }
  }, [api])
  return place
}

/** The button that both places share. It keeps the focus while the app moves, so no key gets lost.
 * @example <MoveButton api={api} place={place} />
 */
function MoveButton({
  api,
  place,
  className,
}: {
  api: AppPlaceAPI
  place: AppPlace
  className?: string
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn('shrink-0 aria-disabled:opacity-50', className)}
      aria-disabled={place.isMoving}
      onClick={() => {
        // Main refuses a second move too; the state here only saves the way.
        if (!place.isMoving) void api.move()
      }}
    >
      Move to Applications
    </Button>
  )
}

/** Tells whether a line was ever finished on this Mac, also in the years before.
 * @example const hasFinishedLine = useHasFinishedLine(store, main)
 */
function useHasFinishedLine({ store, main }: EditorProps): boolean {
  const { generation, workspace } = main
  const isJustFinished = workspace.eligibleUndoCount > 0
  const [isFinishedBefore, setIsFinishedBefore] = useState(false)
  useCycleEffect(() => {
    let alive = true
    void store.host
      .undoHistory(generation, 0, 1)
      .then(({ total }) => alive && setIsFinishedBefore(total > 0))
      // The next finished line asks again.
      .catch(() => undefined)
    return (): void => {
      alive = false
    }
  }, [store, generation, isJustFinished])
  return isJustFinished || isFinishedBefore
}

type EditorProps = {
  store: Pick<DurableEditorStore, 'host'>
  main: Extract<OfflineEditorSnapshot, { phase: 'ready' }>
}

/**
 * The line below the note that offers the move to the Applications folder.
 *
 * {@link NativeEditor} shows it under the save status when CoreLive runs from the DMG or from
 * Downloads. It waits for the first finished line, takes no focus and covers no text. After the move
 * it says for a moment that CoreLive arrived.
 * @example <MoveToApplicationsLine api={api.place} store={store} main={main} />
 */
export function MoveToApplicationsLine({
  api,
  ...editor
}: { api: AppPlaceAPI } & EditorProps) {
  const place = useAppPlace(api)
  if (place?.needsMove)
    return <OfferAfterFirstLine api={api} place={place} {...editor} />
  return <Line message={place?.message ?? null} />
}

/** Holds the offer back until a line was finished, so nothing stands before the first one.
 * @example <OfferAfterFirstLine api={api} place={place} store={store} main={main} />
 */
function OfferAfterFirstLine({
  api,
  place,
  ...editor
}: { api: AppPlaceAPI; place: AppPlace } & EditorProps) {
  if (!useHasFinishedLine(editor)) return <Line message={null} />
  return (
    <Line message={place.message}>
      <MoveButton api={api} place={place} className="text-xs text-foreground" />
    </Line>
  )
}

/** One sentence with its button. The empty status stays mounted, so a screen reader hears the sentence arrive.
 * @example <Line message="CoreLive was already open." />
 */
function Line({
  message,
  children,
}: {
  message: string | null
  children?: ReactNode
}) {
  return (
    <div className="flex items-center gap-3 font-sans text-xs text-muted-foreground">
      <p role="status" className="min-w-0 flex-1 leading-4">
        {message}
      </p>
      {children}
    </div>
  )
}

/**
 * Shows settings that need the Applications folder, and the move in their place anywhere else.
 *
 * macOS and Chrome keep the path of the app for them, and that path goes away with the DMG.
 * {@link ElectronSettingsPage} puts its rows inside.
 * @example <InApplicationsFolder api={api.place}><NativeSwitchRow id="start-at-login" … /></InApplicationsFolder>
 */
export function InApplicationsFolder({
  api,
  children,
}: {
  api: AppPlaceAPI
  children: ReactNode
}) {
  const place = useAppPlace(api)
  if (!place?.needsMove) return <>{children}</>
  return (
    <MoveOffer api={api} place={place}>
      Start at Login, the Chrome extension, updates and AI agents need it there.
    </MoveOffer>
  )
}

/**
 * Asks for the move before agents can be connected, because they keep the path of the app.
 *
 * {@link AgentsSection} shows it above its list when main says that this run may not connect them.
 * @example {list.place === 'outside-applications' && <MoveBeforeAgents api={api.place} />}
 */
export function MoveBeforeAgents({ api }: { api: AppPlaceAPI }) {
  const place = useAppPlace(api)
  if (!place?.needsMove) return null
  return (
    <MoveOffer api={api} place={place}>
      An agent would lose CoreLive here. Connect your agents after the move.
    </MoveOffer>
  )
}

/** The sentence, the reason and the button, as Settings shows them.
 * @example <MoveOffer api={api} place={place}>Updates need it there.</MoveOffer>
 */
function MoveOffer({
  api,
  place,
  children,
}: {
  api: AppPlaceAPI
  place: AppPlace
  children: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="space-y-1">
        <p role="status" className="settings-label">
          {place.message}
        </p>
        <p className="type-small leading-5 text-muted-foreground">{children}</p>
      </div>
      <MoveButton api={api} place={place} />
    </div>
  )
}
