/**
 * The time that every picture of the help shows: 9:40 of the day on which somebody makes it.
 *
 * `pictureClock.mjs` gives it to the fixture, and `drawPicture.ts` to the window.
 * @returns {Date} The time.
 * @example pictureTime().getHours() // => 9
 */
export function pictureTime() {
  const time = new Date()
  time.setHours(9, 40, 0, 0)
  return time
}
