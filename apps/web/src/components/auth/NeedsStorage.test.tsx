import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import LoginPage from '@/app/(account)/login/[[...login]]/page'
import SignUpPage from '@/app/(account)/sign-up/[[...sign-up]]/page'

vi.mock('next/navigation', () => ({
  usePathname: () => '/login',
  useRouter: () => ({ push: vi.fn() }),
}))
// Without storage Clerk stays in this state for ever.
vi.mock('@clerk/nextjs', () => ({
  ClerkFailed: () => null,
  SignIn: () => null,
  SignUp: () => null,
  useClerk: () => ({ loaded: false }),
  useSignIn: () => ({ signIn: {} }),
  useSignUp: () => ({ signUp: {} }),
  useUser: () => ({ user: undefined, isLoaded: false }),
}))
vi.mock('@/components/auth/ElectronLoginForm', () => ({
  ElectronLoginForm: () => null,
  useIsElectron: () => false,
}))
vi.mock('@/components/auth/ElectronSignUpForm', () => ({
  ElectronSignUpForm: () => null,
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// Value: protects=knowing why nobody can sign in; fails_when=the page waits for ever in a browser that blocks cookies and site data; no_claim=what Clerk does there, which browser QA covers.
test.each([
  { path: '/login', Page: LoginPage },
  { path: '/sign-up', Page: SignUpPage },
])('$path says why it cannot work without storage', ({ Page }) => {
  // Arrange
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  })

  // Act
  render(<Page />)

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This browser blocks cookies and site data, and CoreLive needs them to sign you in. Allow them for this site, then reload the page.',
  )
})

test('with storage the login page waits for Clerk without a warning', () => {
  // Arrange / Act
  render(<LoginPage />)

  // Assert
  expect(screen.queryByRole('alert')).toBeNull()
})
