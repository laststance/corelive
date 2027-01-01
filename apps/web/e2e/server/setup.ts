import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import type { TestProject } from 'vitest/node'

import { createDatabase } from './database'
import { startInternet } from './internet'
import { buildWebsite, forgetBuild, startWebsite } from './website'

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

  // What is open already ends also when the next step fails.
  const open: (() => Promise<void> | void)[] = [forgetBuild]
  const end = async (): Promise<void> => {
    for (const close of open.reverse()) await close()
  }
  try {
    buildWebsite()
    const database = await createDatabase()
    open.push(database.drop)
    const internet = await startInternet()
    open.push(internet.close)
    const website = await startWebsite(database.address, internet.address)
    open.push(website.stop)
    project.provide('database', database.address)
    project.provide('internet', internet.address)
    project.provide('sessionKey', internet.key)
    project.provide('website', website.address)
  } catch (error) {
    await end()
    throw error
  }
  return end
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
