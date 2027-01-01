import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'

/** Says in words what a category holds, and what of it is from today.
 * @example describeExp(362, 2) // => '362 finished lines, 2 today'
 */
export function describeExp(total: number, today: number): string {
  return `${describeDayCount(total)}${today > 0 ? `, ${today.toLocaleString('en-US')} today` : ''}`
}
