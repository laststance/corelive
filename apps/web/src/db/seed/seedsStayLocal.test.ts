// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'

/**
 * Both seeds delete rows, and a developer can start them without the npm script, which runs the gate first.
 * The remote address uses the reserved `.invalid` name, so even a broken check reaches no server.
 */
describe('seeds started without their npm script', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetModules()
  })

  test.each([
    ['db:seed', async () => import('./seed')],
    ['seed:dev', async () => import('./seed.dev')],
  ])(
    '%s refuses a remote database before its first query',
    async (command, start) => {
      // Arrange
      vi.stubEnv('DATABASE_URL', 'postgresql://prod-db.invalid:5491/corelive')
      const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
      const printed = vi.spyOn(console, 'error').mockReturnValue()

      // Act
      await start()

      // Assert
      await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1))
      expect(String(printed.mock.calls[0]?.[1])).toContain(
        `[${command}] scripts/assert-local-db.cjs could not prove that DATABASE_URL is local: refusing to seed.`,
      )
      expect(String(printed.mock.calls[0]?.[1])).toContain('prod-db.invalid')
    },
  )
})
