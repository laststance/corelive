import type { ClerkProvider } from '@clerk/nextjs'
import type { ComponentProps } from 'react'

type ClerkProviderProps = ComponentProps<typeof ClerkProvider>

/** Clerk draws the focus as a shadow, which the light shadow of our controls replaces. */
const FOCUS =
  'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring'

/** An outlined button of ours. */
const OUTLINE_BUTTON = `h-9 pointer-coarse:h-11 border border-input bg-background bg-none text-foreground shadow-xs after:hidden hover:bg-accent hover:text-accent-foreground ${FOCUS}`

/** A link in a sentence, high enough for a finger. */
const TEXT_LINK =
  'pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-foreground underline underline-offset-4'

/**
 * The page has the name and the sentence, so the sign-in forms have no box and share its left edge.
 * "Manage account" is a dialog with a width of its own and does not get this.
 */
const FORM_LAYOUT = {
  rootBox: 'w-full',
  cardBox: 'w-full max-w-none',
  header: 'items-start text-left',
  headerTitle: 'text-left outline-none',
  headerSubtitle: 'text-left text-pretty',
  identityPreview: 'mx-0 justify-start px-0',
  dividerLine: 'bg-border',
  footerAction: 'mx-0 w-full items-center justify-start',
  footerItem: '[&_*]:justify-start',
  backRow: 'justify-start',
  backLink: 'mr-auto',
  otpCodeField: 'items-start',
  otpCodeFieldInputs: 'justify-start',
  formFieldLabel: 'text-left',
  // A mistake that is being corrected is not a mistake any more; see useFormCare.
  formField:
    '[&[data-edited]_.cl-formFieldErrorText]:hidden [&[data-edited]_input]:border-input',
} as const

/**
 * Gives Clerk's own forms the colors, corners and sizes of CoreLive, in every theme.
 *
 * The layout of `(account)` passes it to `ClerkProvider`, so sign-in, sign-up and "Manage account" share it. The
 * variables are the tokens of the active theme. The classes work because Clerk's styles are in the layer
 * `clerk`, which `globals.css` puts below the utilities.
 */
export const CLERK_APPEARANCE: ClerkProviderProps['appearance'] = {
  cssLayerName: 'clerk',
  variables: {
    colorPrimary: 'var(--primary)',
    colorPrimaryForeground: 'var(--primary-foreground)',
    colorForeground: 'var(--foreground)',
    colorMutedForeground: 'var(--muted-foreground)',
    colorMuted: 'var(--muted)',
    colorBackground: 'var(--card)',
    colorInput: 'var(--background)',
    colorInputForeground: 'var(--foreground)',
    colorBorder: 'var(--border)',
    colorRing: 'var(--color-ring)',
    colorDanger: 'var(--destructive)',
    colorNeutral: 'var(--foreground)',
    borderRadius: '0.5rem',
    fontSize: '0.875rem',
  },
  options: { elevation: 'flush' },
  signIn: { elements: FORM_LAYOUT },
  signUp: { elements: FORM_LAYOUT },
  elements: {
    // Settings has our own button, which also deletes the finished lines.
    profileSection__danger: 'hidden',
    buttonArrowIcon: 'hidden',
    socialButtonsBlockButtonText: 'text-foreground',
    formButtonPrimary: `h-9 pointer-coarse:h-11 border border-transparent bg-primary bg-none text-sm text-primary-foreground shadow-none after:hidden hover:bg-primary/90 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${FOCUS}`,
    socialButtonsBlockButton: OUTLINE_BUTTON,
    alternativeMethodsBlockButton: OUTLINE_BUTTON,
    alternativeMethodsBlockButtonArrow: 'hidden',
    formFieldInput: `h-9 max-h-none pointer-coarse:h-11 border border-input text-sm shadow-xs aria-invalid:border-destructive pointer-coarse:text-base ${FOCUS}`,
    formFieldInputShowPasswordButton:
      'pointer-coarse:inset-y-0 pointer-coarse:right-0 pointer-coarse:m-0 pointer-coarse:size-11',
    footerActionLink: TEXT_LINK,
    formFieldAction: TEXT_LINK,
    backLink: TEXT_LINK,
    identityPreviewEditButton: 'size-6 pointer-coarse:size-11',
    otpCodeFieldInput: `border border-input bg-background text-foreground shadow-xs aria-invalid:border-destructive ${FOCUS}`,
  },
}

/** One sentence for a mistyped name, whichever field it was typed into. */
const NOT_AN_ADDRESS =
  'This is not an email address or a username. Check it for a typing mistake.'

/** Says what CoreLive Dashboard is for and what to do after a mistake, in place of Clerk's own words.
 * The layout of `(account)` passes it to `ClerkProvider`. */
export const CLERK_TEXTS: ClerkProviderProps['localization'] = {
  signIn: {
    start: {
      title: 'Sign in to CoreLive Dashboard',
      subtitle:
        'See what you finished on your Mac. CoreLive for Mac also works without an account.',
      actionText: 'No account yet?',
      actionLink: 'Create account',
    },
    password: {
      title: 'Enter your password',
      subtitle: 'For this account:',
      actionLink: 'Sign in another way',
    },
    emailCode: {
      title: 'Check your email',
      subtitle: 'We sent a code. It proves that this account is yours.',
      formTitle: 'Code',
      resendButton: 'The code did not come? Send a new one',
    },
    forgotPasswordAlternativeMethods: {
      title: 'Forgot your password?',
      label__alternativeMethods: 'Or sign in another way',
      blockButton__resetPassword: 'Get a code to set a new one',
    },
    forgotPassword: {
      title: 'Set a new password',
      subtitle: 'We sent a code to your email address.',
      subtitle_email: 'We sent a code to your email address.',
      formTitle: 'Code',
      resendButton: 'The code did not come? Send a new one',
    },
    resetPassword: {
      title: 'Set a new password',
      formButtonPrimary: 'Save the new password',
    },
    alternativeMethods: {
      title: 'Sign in another way',
      subtitle: 'Choose one of these.',
      actionText: 'None of them works?',
      actionLink: 'Get help',
      getHelp: {
        title: 'Get help',
        content:
          'Open “Trouble signing in?” below. It has answers and a place to write to us.',
      },
    },
  },
  signUp: {
    start: {
      title: 'Create a CoreLive Dashboard account',
      subtitle:
        'It shows what you finish in CoreLive for Mac. The app also works without an account. With an email address, we send you a code to finish.',
      actionText: 'Already have an account?',
      actionLink: 'Sign in',
    },
    emailCode: {
      title: 'Check your email',
      subtitle: 'We sent a code to your address. Type it here to finish.',
      formTitle: 'Code',
      resendButton: 'The code did not come? Send a new one',
    },
  },
  backButton: 'Back',
  formFieldAction__forgotPassword: 'Forgot password?',
  // The rule stands above the field, because a placeholder goes away with the first letter.
  formFieldLabel__username:
    'Username: 4 or more letters, digits, - or _, with at least one letter',
  formFieldInputPlaceholder__username: 'You can sign in with it',
  formFieldInputPlaceholder__signUpPassword: 'At least 8 characters',
  lastAuthenticationStrategy: 'Last used',
  unstable__errors: {
    form_identifier_not_found:
      'No account has this address or username. Check it, or create an account.',
    form_param_nil: 'This field is empty.',
    form_param_nil__identifier: 'Enter your email address or username.',
    form_param_nil__username: 'Enter a username.',
    form_param_nil__email_address: 'Enter your email address.',
    form_param_nil__password: 'Enter a password.',
    form_param_format_invalid: NOT_AN_ADDRESS,
    form_param_format_invalid__email_address:
      'This address is not complete. Example: name@example.com',
    form_password_incorrect:
      'This is not the password of the account. Try again, or press “Forgot password?”.',
    form_password_pwned:
      'This password is in a public list of stolen passwords. Choose another one.',
    form_password_length_too_short: 'Use at least 8 characters.',
    form_username_invalid_character:
      'Use only letters, digits, - and _ in the username.',
    form_username_needs_non_number_char: 'Add a letter to the username.',
    form_identifier_exists__email_address:
      'This address already has an account. Sign in instead.',
    form_identifier_exists__username:
      'Someone else has this username. Choose another one.',
    passwordComplexity: {
      sentencePrefix: 'The password needs',
      minimumLength: 'at least {{length}} characters',
    },
    zxcvbn: { goodPassword: 'Long enough.' },
    too_many_requests: 'Too many tries. Wait a minute, then try again.',
  },
}
