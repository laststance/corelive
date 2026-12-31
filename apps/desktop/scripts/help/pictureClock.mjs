/**
 * Sets the clock of a fixture to 16:30 of today, so that a picture shows a time at which people work,
 * whenever somebody makes it. The clock goes on from there.
 *
 * `help-pictures.ts` loads it into each fixture with `--import`, also into the worker that writes the
 * lines. The window gets the same time from Playwright.
 *
 * @module pictureClock
 */
import { pictureTime } from './pictureTime.mjs'

const RealDate = Date
const ahead = pictureTime().getTime() - RealDate.now()

globalThis.Date = class extends RealDate {
  constructor(...parts) {
    if (parts.length === 0) super(RealDate.now() + ahead)
    else super(...parts)
  }
  static now() {
    return RealDate.now() + ahead
  }
}
