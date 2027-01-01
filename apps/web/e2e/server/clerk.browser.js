/**
 * Plays Clerk's script in the browser. It reads the person from the session cookie that the test has set, and
 * ends the session when somebody signs out. {@link startInternet} serves it in place of the two real scripts.
 *
 * It has only what `@clerk/nextjs` and our pages ask for. After an update of `@clerk/nextjs`, a page that stays
 * empty or fails in every test points here.
 */
;(() => {
  if (window.Clerk) return
  const token = /(?:^|; )__session=([^;]+)/.exec(document.cookie)?.[1]
  const claims = token
    ? JSON.parse(
        atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')),
      )
    : null
  const email = claims && { emailAddress: claims.email }
  const user = claims && {
    id: claims.sub,
    firstName: null,
    primaryEmailAddress: email,
    emailAddresses: [email],
  }
  const session = claims && {
    id: claims.sid,
    status: 'active',
    user,
    actor: null,
    lastActiveToken: { jwt: { claims } },
    getToken: async () => token,
  }
  const sessions = session ? [session] : []
  const resources = {
    client: { sessions, signedInSessions: sessions },
    session,
    user,
    organization: null,
  }
  const forget = (name) => `${name}=; max-age=0; path=/`
  const signIn = { signIn: null, errors: {}, fetchStatus: 'idle' }

  window.Clerk = {
    ...resources,
    loaded: true,
    status: 'ready',
    version: 'E2E tests',
    on: () => {},
    off: () => {},
    // The session is here already, so each listener hears of it at once.
    addListener: (listener) => {
      listener(resources)
      return () => {}
    },
    signOut: async ({ redirectUrl = '/' } = {}) => {
      document.cookie = forget('__session')
      document.cookie = forget('__client_uat')
      window.location.assign(redirectUrl)
    },
    // The hooks of React read these two.
    __internal_lastEmittedResources: resources,
    __internal_state: {
      __internal_effect: (run) => {
        run()
        return () => {}
      },
      signInSignal: () => signIn,
    },
  }
  window.__internal_ClerkUICtor = class {}
})()
