/**
 * Tells whether a browser is Safari on a Mac, which unpacks a downloaded ZIP by itself.
 *
 * `/download/mac` asks it to choose the file, and the pages ask it to say the right next step, so
 * that both always agree.
 * @param userAgent - What the browser calls itself.
 * @returns
 * - true for Safari on a Mac
 * - false for Chrome, Edge, Firefox, DuckDuckGo and everything unknown; they get the DMG
 * @example isSafari(navigator.userAgent)
 */
export function isSafari(userAgent: string): boolean {
  return (
    userAgent.includes('Macintosh') &&
    /Version\/[\d.]+ .*Safari\//.test(userAgent) &&
    !/Chrom(?:e|ium)|Edg|OPR|FxiOS|CriOS|Ddg/.test(userAgent)
  )
}
