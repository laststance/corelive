// fallow-ignore-file duplicate-export -- each kind of test has its own fixtures under this name
// fallow-ignore-file package-cycle -- only tests and scripts of the two apps read each other, and no build does
import { inject } from 'vitest'

import type { CoreLive, Network } from '../../../desktop/e2e/CoreLive'
import { makeMac, type Mac } from '../../../desktop/e2e/mac'
import { test as base, type Person } from '../person'

/** A test with a person who has two Macs.
 * @example test('a line arrives', async ({ person, mac }) => { const app = await openConnected(mac, person) })
 */
export const test = base
  .extend('mac', makeMac())
  .extend('otherMac', makeMac('-other-mac'))

/** Opens CoreLive on a Mac whose internet is the one of the tests.
 * @param connection - The connection of this Mac when CoreLive starts. `setConnection` changes it later.
 * @example const app = await openCoreLive(mac, person, 'off')
 */
export async function openCoreLive(
  mac: Mac,
  person: Person,
  connection: Network['connection'],
): Promise<CoreLive> {
  return mac.openCoreLive({
    connection,
    website: inject('website'),
    internet: inject('internet'),
    timeZone: person.calendar.timeZone,
  })
}

/** Opens CoreLive on a Mac, and connects it with the account of a person.
 * @example const app = await openConnected(mac, person)
 */
export async function openConnected(
  mac: Mac,
  person: Person,
): Promise<CoreLive> {
  const app = await openCoreLive(mac, person, 'on')
  await app.connect(person.session)
  return app
}
