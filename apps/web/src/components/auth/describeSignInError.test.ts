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
    'Your browser did not open. Open it yourself, then press the button again. Reason: No supported browser found',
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
    'Sign-in did not work. Press the button to try again. Reason: Disk is full',
  ],
])('"%s" tells the person what to do', (reason, sentence) => {
  // Act
  const text = describeSignInError(reason)

  // Assert
  expect(text).toBe(sentence)
})
