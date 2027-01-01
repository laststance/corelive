import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Client, Pool } from 'pg'

/** PostgreSQL of `compose.yml`. It is no setting, so that nothing can send the tests to another server. */
const SERVER = 'localhost:5491'
/** Every database of these tests has such a name, and no other one does. */
const NAME = /^corelive_e2e_[\da-f]{32}$/

/** Writes the address of a database, for the user that `compose.yml` has.
 * @example writeAddress('localhost:5491', 'corelive')
 */
export function writeAddress(server: string, name: string): string {
  const address = new URL(`postgresql://${server}/${name}`)
  address.username = 'postgres'
  address.password = 'password'
  return address.href
}

/**
 * Refuses a database that is not one of these tests. An earlier suite emptied the development database at each
 * run (#56). {@link startWebsite} asks it before it starts anything.
 * @throws When the address leads to any other database, server or port.
 * @example refuseOtherDatabases(writeAddress('localhost:5491', 'corelive')) // throws
 */
export function refuseOtherDatabases(address: string): void {
  const name = address.split('/').at(-1) ?? ''
  if (address !== writeAddress(SERVER, name) || !NAME.test(name))
    throw new Error(
      'The E2E tests run only on a database that they have made themselves.',
    )
}

/** The empty database of one run. */
interface RunDatabase {
  address: string
  /** Deletes the database, also while the website still holds a connection. */
  drop: () => Promise<void>
}

/** Sends one statement to the server itself. */
async function tellServer(statement: string): Promise<void> {
  const client = new Client(writeAddress(SERVER, 'postgres'))
  await client.connect().catch((cause: unknown) => {
    throw new Error(
      'PostgreSQL does not answer on port 5491. Start it with: docker compose up -d',
      { cause },
    )
  })
  await client.query(statement).finally(async () => client.end())
}

/**
 * Makes a new database with all migrations. {@link setup} calls it once for a run.
 * @example const database = await createDatabase()
 */
export async function createDatabase(): Promise<RunDatabase> {
  const name = `corelive_e2e_${randomUUID().replaceAll('-', '')}`
  const address = writeAddress(SERVER, name)
  const drop = async (): Promise<void> =>
    tellServer(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  await tellServer(`CREATE DATABASE "${name}"`)
  const pool = new Pool({ connectionString: address })
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: join(import.meta.dirname, '../../drizzle'),
    })
  } catch (error) {
    await drop()
    throw error
  } finally {
    await pool.end()
  }
  return { address, drop }
}
