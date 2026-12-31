/**
 * Where the running CoreLive is on this Mac, in the words that the person reads.
 *
 * Main owns it (`electron/applicationsFolder.ts`). LiveEditor and Settings show it.
 */
export interface AppPlace {
  /** It runs from the DMG, from Downloads or from another place outside the Applications folder. */
  needsMove: boolean
  isMoving: boolean
  /** One sentence, or null when there is nothing to say. */
  message: string | null
}

/** What LiveEditor and Settings may ask main about the place of the app. */
export interface AppPlaceAPI {
  read: () => Promise<AppPlace>
  /** Saves the writing, moves the app and starts it again. The answer comes through {@link onChanged}. */
  move: () => Promise<void>
  onChanged: (listener: (place: AppPlace) => void) => () => void
}
