import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'

const isProtectedRoute = createRouteMatcher([
  '/home(.*)',
  '/skill-tree(.*)',
  // /settings is web-reachable (D15) but still requires auth like the rest of
  // the app — the settings it edits belong to a signed-in user's experience.
  '/settings(.*)',
  // NOTE: /login-shell is intentionally NOT protected: the Electron login
  // window renders its signed-out OAuth front door there and Clerk re-renders
  // it in place after a native sign-in (pinned by src/proxy.test.ts).
])

const middleware = clerkMiddleware(async (auth, req) => {
  if (!isProtectedRoute(req)) {
    return
  }

  const { isAuthenticated } = await auth()

  if (!isAuthenticated) {
    const loginUrl = new URL('/login', req.url)
    loginUrl.searchParams.set('redirect_url', req.url)
    return NextResponse.redirect(loginUrl)
  }
})

export default middleware

export const config = {
  // Only the pages of `app/(account)` and the API. Whoever reads the public pages meets no sign-in
  // service, not even for a redirect. A new page with an account needs an entry here.
  matcher: [
    '/home/:path*',
    '/skill-tree/:path*',
    '/settings/:path*',
    '/login/:path*',
    '/login-shell/:path*',
    '/sign-up/:path*',
    '/oauth/:path*',
    '/desktop-auth/:path*',
    '/(api|trpc)(.*)',
  ],
}
