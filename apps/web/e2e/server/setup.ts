import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import type { TestProject } from 'vitest/node'

import { createDatabase } from './database'
import { startInternet } from './internet'
import { buildWebsite, startWebsite } from './website'

/**
 * Prepares one run: the built website, an empty database and the made-up internet. Vitest calls it once before
 * all files.
 * @returns What ends the run.
 */
export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const failures = join(import.meta.dirname, '../failures')
  // Pictures of an earlier run would pass for those of this one.
  rmSync(failures, { recursive: true, force: true })
  mkdirSync(failures)

  const database = await createDatabase()
  try {
    const internet = await startInternet()
    await buildWebsite(internet.address)
    const website = await startWebsite(database.address, internet.address)
    project.provide('database', database.address)
    project.provide('internet', internet.address)
    project.provide('sessionKey', internet.key)
    project.provide('website', website.address)
    return async (): Promise<void> => {
      website.stop()
      await database.drop()
    }
  } catch (error) {
    await database.drop()
    throw error
  }
}

declare module 'vitest' {
  export interface ProvidedContext {
    /** Address of the database of this run. */
    database: string
    /** Address of the made-up internet. */
    internet: string
    /** Signs the sessions of the made-up Clerk. */
    sessionKey: string
    /** Address of the website. */
    website: string
    /** The engine of the browser. */
    engine: 'chromium' | 'webkit'
  }
}
