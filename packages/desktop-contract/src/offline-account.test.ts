import { describe, expect, test } from 'vitest'

import { SignOutResultSchema } from './offline-account'

// Value: protects=sign-out residual cookie report carries what Settings must show; fails_when=residual variant parses without cookieNames/domains or an unknown status passes; why_new=no schema test existed; seam=none; no_claim=sign-out producer
describe('SignOutResultSchema', () => {
  test('accepts a residual-cookie result that names cookies and domains', () => {
    // Arrange
    const input = {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__session'],
      domains: ['corelive.app'],
    }

    // Act
    const result = SignOutResultSchema.safeParse(input)

    // Assert
    expect(result.success).toBe(true)
    expect(result.data).toEqual(input)
  })

  test.each([
    [
      'missing cookieNames',
      {
        status: 'signed-out-residual',
        code: 'SIGNOUT_RESIDUAL_COOKIE',
        domains: [],
      },
    ],
    [
      'missing domains',
      {
        status: 'signed-out-residual',
        code: 'SIGNOUT_RESIDUAL_COOKIE',
        cookieNames: [],
      },
    ],
    ['wrong code', { status: 'flush-failed', code: 'SIGNOUT_RESIDUAL_COOKIE' }],
    ['unknown status', { status: 'maybe-signed-out' }],
  ])('rejects %s', (_label, input) => {
    // Arrange / Act
    const result = SignOutResultSchema.safeParse(input)

    // Assert
    expect(result.success).toBe(false)
  })
})
