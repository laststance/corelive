import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** The one fail-closed local-DB gate, also run by every `db:*` npm script. */
const LOCAL_DB_GATE = fileURLToPath(
  new URL('../../../scripts/assert-local-db.cjs', import.meta.url),
)

/**
 * Throws unless `DATABASE_URL` provably points at the local database of CoreLive.
 *
 * Both seeds call it before their first query. `pnpm db:seed` and `pnpm seed:dev` run the same gate first, but
 * `tsx src/db/seed/seed.ts` skips it. The gate judges its fallback when the URL is unset, while the shared client
 * would follow PGHOST / PGUSER / PGDATABASE, so an unset URL is refused here.
 *
 * @param command - The npm script of the caller, named in the message.
 * @throws When `DATABASE_URL` is unset, or when the gate cannot prove that it is local.
 * @example
 * assertLocalDatabase('db:seed') // throws for postgresql://prod.neon.tech/db
 */
export function assertLocalDatabase(command: 'db:seed' | 'seed:dev'): void {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      `[${command}] DATABASE_URL is not set: refusing to seed, because the connection would not be the local database the gate approved.`,
    )
  }
  try {
    execFileSync(process.execPath, [LOCAL_DB_GATE], { stdio: 'pipe' })
  } catch (error) {
    const gateReason =
      error && typeof error === 'object' && 'stderr' in error
        ? String(error.stderr ?? '')
        : ''
    throw new Error(
      `[${command}] scripts/assert-local-db.cjs could not prove that DATABASE_URL is local: refusing to seed.\n${gateReason}`,
    )
  }
}
