import { expect, test } from 'vitest'

import {
  BROWSER_DID_NOT_OPEN,
  describeSignInError,
} from './describeSignInError'

// Value: protects=each failure of the Mac app's sign-in names the next step; fails_when=a raw message for programmers, or advice that needs what just failed; no_claim=every message Clerk can send.
test.each([
  [
    BROWSER_DID_NOT_OPEN,
    'Your browser did not open. Open it yourself, then press the button again.',
  ],
  [
    'No supported browser found',
    'Your browser did not open. Open it yourself, then press the button again.',
  ],
  [
    'OAuth session expired. Please try again.',
    'This sign-in took too long. Press the button to start again.',
  ],
  [
    'Second factor required',
    'Your account asks for one more step. Sign in at corelive.app in your browser first, then press the button again.',
  ],
  [
    'Invalid OAuth callback: missing state parameter',
    'The answer from your browser was not complete. Press the button to start again.',
  ],
  [
    'Disk is full',
    'Something happened that we did not expect. Press the button to try again.',
  ],
  // What Clerk says about a ticket that it does not take.
  [
    'ticket_invalid',
    'Something happened that we did not expect. Press the button to try again.',
  ],
  // The browser did open here, and its name in the message does not mean otherwise.
  [
    'Additional sign-in steps are required. Please complete sign-in in the browser.',
    'Your account asks for one more step. Sign in at corelive.app in your browser first, then press the button again.',
  ],
  ['Unknown', 'Press the button to try again.'],
  // What the browser page sends when somebody gives up there.
  [
    'access_denied',
    'You stopped it in the browser. Press the button to start again.',
  ],
  [
    'fetch failed: ECONNRESET',
    'There was no connection. Check it, then press the button again.',
  ],
])('"%s" tells the person what to do', (reason, sentence) => {
  // Act
  const text = describeSignInError(reason)

  // Assert
  expect(text).toBe(sentence)
})
