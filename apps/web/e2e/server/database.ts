import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Client, Pool } from 'pg'

/** PostgreSQL of `compose.yml`. It is no setting, so that nothing can send the tests to another server. */
const SERVER = 'localhost:5491'
/** Every database of these tests has such a name, with the process that made it, and no other one does. */
const NAME = /^corelive_e2e_(\d+)_[\da-f]{8}$/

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
 * Refuses every database that this run has not made. An earlier suite emptied the development database at each
 * run (#56). {@link startWebsite} asks it before it starts anything.
 * @throws When the address leads to any other database, server or port.
 * @example refuseOtherDatabases(writeAddress('localhost:5491', 'corelive')) // throws
 */
export function refuseOtherDatabases(address: string): void {
  const name = address.split('/').at(-1) ?? ''
  if (
    address !== writeAddress(SERVER, name) ||
    NAME.exec(name)?.[1] !== String(process.pid)
  )
    throw new Error(
      'The E2E tests run only on a database that they have made themselves.',
    )
}

/** Tells whether the run that made a database still goes on. */
function isRunning(processId: number): boolean {
  try {
    // Signal 0 only asks.
    process.kill(processId, 0)
    return true
  } catch (error) {
    // Only this answer means that there is no such process. Another one means that it belongs to somebody else.
    return !(
      error instanceof Error &&
      'code' in error &&
      error.code === 'ESRCH'
    )
  }
}

/** The empty database of one run. */
interface RunDatabase {
  address: string
  /** Deletes the database, also while something still holds a connection. */
  drop: () => Promise<void>
}

/**
 * Makes a new database with all migrations, and deletes those of runs that were stopped halfway.
 * {@link setup} calls it once for a run.
 * @example const database = await createDatabase()
 */
export async function createDatabase(): Promise<RunDatabase> {
  const name = `corelive_e2e_${process.pid}_${randomBytes(4).toString('hex')}`
  const address = writeAddress(SERVER, name)
  /** Lets the server itself do something, because nobody can be in a database that comes or goes. */
  const tellServer = async (statement: string): Promise<{ name: string }[]> => {
    const client = new Client(writeAddress(SERVER, 'postgres'))
    await client.connect().catch((cause: unknown) => {
      throw new Error(
        'PostgreSQL does not answer on port 5491. Start it with: docker compose up -d',
        { cause },
      )
    })
    try {
      return (await client.query<{ name: string }>(statement)).rows
    } finally {
      await client.end()
    }
  }
  const drop = async (old = name): Promise<void> =>
    void (await tellServer(`DROP DATABASE IF EXISTS "${old}" WITH (FORCE)`))

  for (const { name: old } of await tellServer(
    'SELECT datname AS name FROM pg_database',
  )) {
    const processId = NAME.exec(old)?.[1]
    if (processId && !isRunning(Number(processId))) await drop(old)
  }
  await tellServer(`CREATE DATABASE "${name}"`)
  const pool = new Pool({ connectionString: address })
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: join(import.meta.dirname, '../../drizzle'),
    }).finally(async () => pool.end())
  } catch (error) {
    await drop()
    throw error
  }
  return { address, drop: async (): Promise<void> => drop() }
}
