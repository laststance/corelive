/**
 * The time that every picture of the help shows: 16:30 of the day on which somebody makes it.
 *
 * It is an afternoon, like in the pictures of the start page, so that the lines of today in the `year` fixture
 * lie in the hours before it, and none in the night.
 *
 * `pictureClock.mjs` gives it to the fixture, and `drawPicture.ts` to the window.
 * @returns {Date} The time.
 * @example pictureTime().getHours() // => 16
 */
export function pictureTime() {
  const time = new Date()
  time.setHours(16, 30, 0, 0)
  return time
}
