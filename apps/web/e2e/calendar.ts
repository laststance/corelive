// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `person`
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

/** Places without daylight saving time, never more than six hours apart. None has the days of UTC, the time of the
 * server, so a day of the server in place of one of the person turns a test red. */
const PLACES = [
  { timeZone: 'Pacific/Honolulu', hours: -10 },
  { timeZone: 'America/Bogota', hours: -5 },
  { timeZone: 'Africa/Lagos', hours: 1 },
  { timeZone: 'Asia/Karachi', hours: 5 },
  { timeZone: 'Asia/Tokyo', hours: 9 },
]

/** The days and clocks where a person lives. */
export class Calendar {
  private constructor(
    readonly timeZone: string,
    private readonly hours: number,
    /** Midnight of today, on a clock of UTC. */
    private readonly today: number,
  ) {}

  /** Finds a place where it is between 9:00 and 15:00 now, so that no test runs into another day.
   * @example const calendar = Calendar.aroundNoon()
   */
  static aroundNoon(): Calendar {
    const awayFromNoon = (hours: number): number =>
      Math.abs(((Date.now() + hours * HOUR_MS) % DAY_MS) - DAY_MS / 2)
    const [place = { timeZone: 'UTC', hours: 0 }] = PLACES.toSorted(
      (left, right) => awayFromNoon(left.hours) - awayFromNoon(right.hours),
    )
    const now = Date.now() + place.hours * HOUR_MS
    return new Calendar(place.timeZone, place.hours, now - (now % DAY_MS))
  }

  /** Gives the moment of a time of day here.
   * @example calendar.moment(1, '23:59') // => yesterday, one minute before midnight
   */
  moment(daysAgo: number, time: string): number {
    const [hour = 0, minute = 0] = time.split(':').map(Number)
    return (
      this.today -
      daysAgo * DAY_MS +
      (hour - this.hours) * HOUR_MS +
      minute * 60_000
    )
  }

  /** Writes a day as the website does.
   * @example calendar.nameDay(1) // => 'Thursday, December 31, 2026'
   * @example calendar.nameDay(1, 'long') // => 'December 31, 2026'
   */
  nameDay(daysAgo: number, dateStyle: 'full' | 'long' = 'full'): string {
    return new Intl.DateTimeFormat('en-US', {
      dateStyle,
      timeZone: 'UTC',
    }).format(this.today - daysAgo * DAY_MS)
  }
}
