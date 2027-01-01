'use client'

import { ChevronRight } from 'lucide-react'

import { REPORT_URL } from '@/lib/constants/help'

const LINK_CLASS =
  'rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** Where a person needs help: a step of the two forms, a page that the Mac app opened in the browser, or the window
 * of the Mac app. */
export type HelpTopicName =
  | 'sign-in'
  | 'sign-up'
  | 'code-sign-in'
  | 'code-reset'
  | 'code-new-browser'
  | 'code-sign-up'
  | 'new-password'
  | 'browser'
  | 'window'

interface HelpTopic {
  title: string
  items: { question: string; answer: string }[]
}

/** The questions about a code. Only the one about the mailbox has another answer for each code.
 * @param isNewAddress - Whether nobody has used the address yet. Then a typing mistake in it is the likeliest cause.
 * @example codeHelp('Press “Change the address”, and take one that you can open.', true)
 */
function codeHelp(withoutMailbox: string, isNewAddress = false): HelpTopic {
  return {
    title: 'No code, or it does not work?',
    items: [
      {
        question: 'The code does not arrive.',
        answer: `${isNewAddress ? 'Look whether the address above is right, and look into the spam folder.' : 'Look into the spam folder.'} Then send a new code, which is possible every half minute.`,
      },
      {
        question: 'The code is refused.',
        answer:
          'Only the newest code works. If you asked for more than one, take it from the last email.',
      },
      { question: 'I cannot open this mailbox.', answer: withoutMailbox },
    ],
  }
}

/** Opens and heads the help in the window of the Mac app, which has no room for a folded line. */
export const WINDOW_HELP_TITLE = 'Trouble signing in?'

/** What stops people most often, with what helps. */
const ANSWERS: Record<HelpTopicName, HelpTopic> = {
  'sign-in': {
    title: 'Trouble signing in?',
    items: [
      {
        question: 'I forgot my password.',
        answer:
          'Type your address, and press “Forgot password?”. We send you a code, and then you set a new one.',
      },
      {
        question: 'I never had a password.',
        answer:
          'An account made with Google has none. Press “Continue with Google”, or press “Email me a code”.',
      },
      {
        question: 'I forgot which address I used.',
        answer:
          'On your Mac, CoreLive ▸ Settings ▸ Account shows it. Or search your mail for the code that we sent when you made the account.',
      },
      {
        question: 'The buttons do nothing.',
        answer:
          'A blocker in the browser stops them. Allow cookies and scripts for this site, then reload the page.',
      },
    ],
  },
  'sign-up': {
    title: 'Questions about the account?',
    items: [
      {
        question: 'What leaves my Mac?',
        answer:
          'Nothing, until you press “Connect this Mac” in CoreLive ▸ Settings ▸ Account. Then your finished lines come here, the earlier ones too, with their times and the names of your categories.',
      },
      {
        question: 'What stays on my Mac?',
        answer:
          'The text of your notes and files. A file that you opened has a category with its name, and that name comes here.',
      },
      {
        question: 'What is the username for?',
        answer:
          'You can sign in with it in place of the address. Nobody else sees it, and you can change it later.',
      },
      {
        question: 'Can I leave again?',
        answer:
          'Yes. In Settings you can download every finished line as text, and delete the account.',
      },
    ],
  },
  'code-sign-in': codeHelp(
    'Go back, and use your password. “Continue with Google” works too, when your Google account has the same address.',
  ),
  'code-reset': codeHelp(
    '“Continue with Google” signs you in without a password, when your Google account has the same address. Or use a browser in which you are still signed in.',
  ),
  'code-new-browser': codeHelp(
    'A browser in which you signed in before asks for no code. “Continue with Google” works too, when your Google account has the same address.',
  ),
  'code-sign-up': codeHelp(
    'Press “Change the address”, and take one that you can open.',
    true,
  ),
  'new-password': {
    title: 'Questions about the new password?',
    items: [
      {
        question: 'Why was my password refused?',
        answer:
          'It needs 8 or more characters. One that stands in a public list of stolen passwords is refused too, because others try those first. Choose one that you use nowhere else.',
      },
      {
        question: 'What happens to CoreLive on my Mac?',
        answer:
          'It works on, and keeps every finished line. To send them here again, sign in there once more in Settings ▸ Account.',
      },
    ],
  },
  window: {
    title: WINDOW_HELP_TITLE,
    items: [
      {
        question: 'The browser does not open.',
        answer:
          'Open your browser yourself, then press the button again. macOS uses the browser that is set in System Settings ▸ Desktop & Dock.',
      },
      {
        question: 'The browser took the wrong account.',
        answer:
          'Press “Continue in your browser” once more, or “Open browser again”. The browser asks which account you want.',
      },
      {
        question: 'Do I need an account?',
        answer:
          'No. Close this window and go on writing. The account shows your finished lines in the browser too.',
      },
      {
        question: 'Something else?',
        answer:
          'In CoreLive, choose Help ▸ Documentation, and look for “account”.',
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
          'Press the button in CoreLive once more. This browser then asks which account you want.',
      },
    ],
  },
}

/** The questions of a topic with their answers.
 * @example <HelpAnswers topic="window" />
 */
export function HelpAnswers({ topic }: { topic: HelpTopicName }) {
  return (
    <dl className="space-y-3">
      {ANSWERS[topic].items.map(({ question, answer }) => (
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
            You need an account there, and everybody can read it. Leave out your
            password and your address.
          </dd>
        </div>
      )}
    </dl>
  )
}

/**
 * Answers for people who cannot sign in, in place and folded, because they cannot reach the Help of the Dashboard.
 * {@link AuthStep} shows it below each form, and the browser pages of the Mac app's sign-in below their message.
 * @param topic - The step that it stands on.
 * @example <SignInHelp topic="sign-in" />
 */
export function SignInHelp({ topic }: { topic: HelpTopicName }) {
  return (
    <details className="group">
      <summary
        className={`inline-flex cursor-pointer list-none items-center gap-1 pointer-coarse:min-h-11 ${LINK_CLASS} [&::-webkit-details-marker]:hidden`}
      >
        <ChevronRight
          aria-hidden="true"
          className="size-4 group-open:rotate-90"
        />
        {ANSWERS[topic].title}
      </summary>
      <div className="mt-3">
        <HelpAnswers topic={topic} />
      </div>
    </details>
  )
}
