/** The sign-in window plays a visitor without a session, unless `?signed=in` is set. */
const isSignedOut = (): boolean => {
  const parameters = new URLSearchParams(window.location.search)
  return (
    parameters.get('view') === 'sign-in-window' &&
    parameters.get('signed') !== 'in'
  )
}

// Synthetic identity only. No Clerk client, cookies or authentication requests.
const USER = {
  id: 'synthetic-settings-qa',
  firstName: 'Hana',
  emailAddresses: [{ emailAddress: 'hana@example.com' }],
}
export const useUser = () => ({
  isLoaded: true,
  isSignedIn: !isSignedOut(),
  user: isSignedOut() ? null : USER,
})
export const useAuth = () => ({
  isLoaded: true,
  isSignedIn: !isSignedOut(),
  userId: isSignedOut() ? null : USER.id,
  getToken: async () => null,
})
export const useSignIn = () => ({ isLoaded: true, signIn: null })
export const useClerk = () => ({
  signOut: async () => undefined,
  openUserProfile: () => undefined,
})
