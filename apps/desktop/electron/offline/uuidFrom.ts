import { createHash } from 'node:crypto'

/**
 * Derives a stable, valid v4-shaped UUID, so that a step that runs again yields the same id.
 *
 * The migration of old files and {@link separateRows} call it: both can read the same file twice.
 * @example uuidFrom('row 1') === uuidFrom('row 1') // => true
 */
export function uuidFrom(seed: string): string {
  const digest = createHash('sha256').update(seed).digest('hex')
  const variant = '89ab'[Number.parseInt(digest[16]!, 16) % 4]!
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-${variant}${digest.slice(17, 20)}-${digest.slice(20, 32)}`
}
