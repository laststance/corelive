/**
 * How far CoreLive is, as people read it beside its name and behind its version.
 *
 * It imports nothing, because the page for a failed website uses it too. The version that machines
 * read never gets the word: with `0.37.0-alpha` in package.json, electron-builder would write another
 * update file, and no installed CoreLive would find an update any more.
 */

/**
 * The word for the stage. When it is empty, no screen has it any more.
 *
 * Nothing can read it in the title of the DMG (`electron-builder.json`), in the README, in PRODUCT.md and in
 * the article `alpha` of the help, so these change by hand. `scripts/release-stage.test.ts` names them.
 */
export const RELEASE_STAGE: string = 'Alpha'

/** What the stage means for somebody who decides about CoreLive. The download page and the About window say it. */
export const RELEASE_STAGE_NOTE = RELEASE_STAGE
  ? `CoreLive is in ${RELEASE_STAGE.toLowerCase()}: it changes often, and a new version can work differently. Your notes stay in a file on your Mac.`
  : ''

/**
 * Adds the stage to a version, or to the name where no other style is possible, such as in a title.
 *
 * Every text with a version that a person reads uses it, and ESLint refuses a version without it.
 * Never use it for a file name, an address, a comparison, or an answer to a program.
 * @param text - A version such as `0.37.0`, or the name.
 * @returns The text with the stage, or unchanged when there is no stage.
 * @example withStage('0.37.0') // => '0.37.0 Alpha'
 */
export function withStage(text: string): string {
  return RELEASE_STAGE ? `${text} ${RELEASE_STAGE}` : text
}
