'use client'

import { ChevronRight } from 'lucide-react'

import { REPORT_URL } from '@/lib/constants/help'

const LINK_CLASS =
  'rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** Where a person needs help: one of the two forms, a page that the Mac app opened in the browser, or the window of the Mac app. */
type HelpTopicName = 'sign-in' | 'sign-up' | 'browser' | 'window'

const BLOCKED = {
  question: 'The form does not appear.',
  answer:
    'A blocker in the browser stops it. Allow cookies and scripts for this site, then reload the page.',
}
const NO_CODE = {
  question: 'The code does not arrive.',
  answer:
    'Look into the spam folder. A new code is one press away after half a minute.',
}

/** What stops people most often, with what helps. */
const ANSWERS: Record<
  HelpTopicName,
  { title: string; items: { question: string; answer: string }[] }
> = {
  'sign-in': {
    title: 'Forgot your password, or trouble signing in?',
    items: [
      {
        question: 'I forgot my password.',
        answer:
          'Press “Forgot password?”. It stands beside the password, after your address and Continue. An account made with Google has no password: use Continue with Google.',
      },
      {
        question: 'I forgot which address I used.',
        answer:
          'On your Mac, CoreLive ▸ Settings ▸ Account shows it. Or search your mail for the code that we sent when you made the account.',
      },
      BLOCKED,
      NO_CODE,
    ],
  },
  'sign-up': {
    title: 'Questions about the account?',
    items: [
      {
        question: 'Do I need an account?',
        answer:
          'No. CoreLive for Mac works without one. The account shows your finished lines in the browser too.',
      },
      {
        question: 'What happens to my account later?',
        answer:
          'In Settings you can download every finished line as text, change the address and the password, and delete the account.',
      },
      NO_CODE,
    ],
  },
  window: {
    title: 'Trouble signing in?',
    items: [
      {
        question: 'The browser does not open.',
        answer:
          'Open your browser yourself, then press the button again. macOS uses the browser that is set in System Settings ▸ Desktop & Dock.',
      },
      {
        question: 'My account has a password and not Google.',
        answer:
          'Sign in at corelive.app in your browser first. Then press the button here.',
      },
      {
        question: 'The browser took the wrong account.',
        answer:
          'Sign out at corelive.app in the browser. Then press the button here again.',
      },
      {
        question: 'Do I need an account?',
        answer:
          'No. Close this window and go on writing. The account shows your finished lines in the browser too.',
      },
    ],
  },
  browser: {
    title: 'Trouble signing in?',
    items: [
      {
        question: 'CoreLive does not open.',
        answer:
          'Open it yourself. If it still asks you to sign in, press its button again.',
      },
      {
        question: 'I want to use another account.',
        answer:
          'Sign out of CoreLive Dashboard in this browser first. Then press the button in CoreLive again.',
      },
      {
        question: 'My account has a password and not Google.',
        answer:
          'Sign in at corelive.app in this browser. Then press the button in CoreLive again.',
      },
    ],
  },
}

/**
 * Answers for people who cannot sign in, in place, because they cannot reach the Help of the Dashboard.
 * {@link AuthFrame} shows it below the forms, and {@link OAuthError} on a failed browser page.
 * @param topic - The page that it stands on.
 * @example <SignInHelp topic="sign-in" />
 */
export function SignInHelp({ topic }: { topic: HelpTopicName }) {
  const { title, items } = ANSWERS[topic]
  return (
    <details
      className="group scroll-mt-4"
      onToggle={({ currentTarget }) => {
        // The window of the Mac app is low, so an opened answer would stand below its edge.
        if (currentTarget.open && topic === 'window')
          void currentTarget.scrollIntoView({ block: 'start' })
      }}
    >
      <summary
        className={`pointer-coarse:min-h-11 inline-flex cursor-pointer list-none items-center gap-1 ${LINK_CLASS} [&::-webkit-details-marker]:hidden`}
      >
        <ChevronRight
          aria-hidden="true"
          className="size-4 group-open:rotate-90"
        />
        {title}
      </summary>
      <dl className="mt-3 space-y-3">
        {items.map(({ question, answer }) => (
          <div key={question}>
            <dt className="font-medium text-foreground">{question}</dt>
            <dd>{answer}</dd>
          </div>
        ))}
        {/* The window of the Mac app opens no links. */}
        {topic === 'window' ? null : (
          <div>
            <dt className="font-medium text-foreground">Something else?</dt>
            <dd>
              <a
                href={REPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center ${LINK_CLASS}`}
              >
                Write to us on GitHub
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </dd>
            <dd>
              Leave out your password and your address. Everybody can read it.
            </dd>
          </div>
        )}
      </dl>
    </details>
  )
}
