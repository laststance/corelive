/**
 * Says how many lines a day holds, for the heatmap, its tooltip and the card of today.
 * @example describeDayCount(1) // => '1 finished line'
 */
export function describeDayCount(count: number): string {
  return `${count.toLocaleString('en-US')} finished line${count === 1 ? '' : 's'}`
}
