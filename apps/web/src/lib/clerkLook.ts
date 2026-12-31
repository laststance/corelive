import type { ClerkProvider } from '@clerk/nextjs'
import type { ComponentProps } from 'react'

type ClerkProviderProps = ComponentProps<typeof ClerkProvider>

/** Clerk draws the focus as a shadow, which the light shadow of our controls replaces. */
const FOCUS =
  'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring'

/** An outlined button of ours. Clerk gives its buttons an `--accent` of their own, the filled color, so the
 * hover color is another token. */
const OUTLINE_BUTTON = `h-9 pointer-coarse:h-11 border border-input bg-background bg-none text-foreground shadow-xs after:hidden hover:bg-muted hover:text-foreground ${FOCUS}`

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
  backRow: 'ml-0 mr-auto justify-start',
  backLink: 'mr-auto',
  otpCodeField: 'mx-0 w-full items-start [&>div]:w-full',
  otpCodeFieldInputs: 'justify-start',
  otpCodeFieldErrorText:
    'w-full text-left text-[0.8125rem] leading-[1.125rem] [&_svg]:hidden',
  // It also stands there when the request for a code got lost.
  otpCodeFieldSuccessText: 'hidden',
  formResendCodeLink:
    'ml-0 mr-auto [&:not(:disabled)]:text-foreground [&:not(:disabled)]:underline [&:not(:disabled)]:underline-offset-4',
  formFieldLabel: 'text-left',
  // Clerk measures the box of a reason once, and that can be while the reason is still hidden. So the box takes
  // the height of its text by itself. The reason before lies in the same place, invisible.
  // A mistake that is being corrected is not a mistake any more, and a rule that is broken stands below its
  // field at once; see useFormCare.
  formField:
    '[&_div:has(>.cl-formFieldErrorText)]:!grid [&_div:has(>.cl-formFieldErrorText)]:!h-auto [&_div:has(>.cl-formFieldErrorText)>*]:!static [&_div:has(>.cl-formFieldErrorText)>*]:[grid-area:1/1] [&:is([data-edited],[data-untouched])_.cl-formFieldErrorText]:hidden [&:is([data-edited],[data-untouched]):not([data-hint])_input]:border-control-border [&:is([data-edited],[data-hint])>span]:hidden [&[data-hint]>div:last-child:not(:first-child)]:hidden [&[data-hint]_.cl-formFieldHintText]:hidden [&[data-hint]_.cl-formFieldInfoText]:hidden [&[data-hint]_input]:border-destructive after:mt-1 after:w-full after:text-pretty after:text-left after:text-[0.8125rem] after:leading-[1.125rem] [&[data-note]_.cl-formFieldHintText]:hidden [&[data-note]_.cl-formFieldInfoText]:hidden [&[data-note]_.cl-formFieldSuccessText]:hidden [&[data-wrong]:not([data-hint])]:after:hidden data-[note]:after:text-muted-foreground data-[note]:after:content-[attr(data-note)] [&[data-hint]]:after:text-destructive [&[data-hint]]:after:content-[attr(data-hint)]',
  // One look for every mistake, whoever found it.
  formFieldErrorText: 'text-[0.8125rem] leading-[1.125rem] [&_svg]:hidden',
  // Our own help stands below the form. Clerk's page has only a button for an address that nobody reads.
  footerAction__havingTrouble: 'hidden',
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
    // While it turns, Clerk hides the word with a style of the element.
    formButtonPrimary: `h-9 pointer-coarse:h-11 border border-transparent bg-primary bg-none text-sm text-primary-foreground shadow-none after:hidden hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_12%)] focus-visible:ring-offset-2 focus-visible:ring-offset-background [&_.cl-spinner]:static [&_.cl-spinner+span]:!visible ${FOCUS}`,
    socialButtonsBlockButton: OUTLINE_BUTTON,
    alternativeMethodsBlockButton: OUTLINE_BUTTON,
    alternativeMethodsBlockButtonArrow: 'hidden',
    // The box for "Sign out of all other devices" has the same class as the fields.
    formFieldInput: `h-9 max-h-none [&[type=checkbox]]:size-4 [&[type=checkbox]]:min-w-4 pointer-coarse:h-11 border border-control-border text-sm shadow-xs aria-invalid:border-destructive pointer-coarse:text-base ${FOCUS}`,
    formFieldInputShowPasswordButton:
      'text-muted-foreground hover:text-foreground pointer-coarse:inset-y-0 pointer-coarse:right-0 pointer-coarse:m-0 pointer-coarse:size-11',
    footerActionLink: TEXT_LINK,
    formFieldAction: TEXT_LINK,
    backLink: TEXT_LINK,
    // A pencil alone does not say that it leads back.
    identityPreviewEditButton:
      'h-6 w-auto gap-1 px-1 text-sm text-foreground underline underline-offset-4 after:static after:bg-none after:opacity-100 after:content-["Change"] pointer-coarse:h-11 pointer-coarse:px-3',
    // The field for the code lies invisible over the boxes, so a box has to show where the next digit goes.
    otpCodeFieldInput: `pointer-coarse:size-11 pointer-coarse:max-h-none pointer-coarse:text-base data-[focus-within=true]:border-ring data-[focus-within=true]:ring-2 data-[focus-within=true]:ring-ring border border-control-border bg-background text-foreground shadow-xs aria-invalid:border-destructive ${FOCUS}`,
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
    // Its title is not the one of the next step, or a right code would look like no answer; see useFormCare.
    forgotPassword: {
      title: 'Check your email',
      subtitle: 'We sent a code. After it you set a new password.',
      subtitle_email: 'We sent a code. After it you set a new password.',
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
    },
  },
  signUp: {
    start: {
      title: 'Create a CoreLive Dashboard account',
      subtitle:
        'When you have connected your Mac, your finished lines come here, the earlier ones too, with their times and the names of your categories and opened files. The text of your notes and files stays on your Mac.',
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
  // The rules stand below the field as soon as one is broken; see useFormCare.
  formFieldLabel__username: 'Username',
  formFieldLabel__emailAddress: 'Email address',
  formFieldInputPlaceholder__username: '',
  formFieldInputPlaceholder__signUpPassword: '',
  // The label above the field says the same.
  formFieldInputPlaceholder__emailAddress: '',
  formFieldInputPlaceholder__emailAddress_username: '',
  formFieldInputPlaceholder__password: '',
  lastAuthenticationStrategy: 'Last used',
  unstable__errors: {
    form_identifier_not_found:
      'No account has this address or username. Check it, or create an account.',
    form_param_nil: 'This field is empty.',
    form_param_nil__identifier: 'Enter your email address or username.',
    form_param_nil__username: 'Enter a username.',
    form_param_nil__email_address: 'Enter your email address.',
    form_param_nil__password: 'Enter a password.',
    form_param_nil__code: 'Type all digits of the code.',
    form_param_format_invalid: NOT_AN_ADDRESS,
    form_param_format_invalid__email_address:
      'This address is not complete. Example: name@example.com',
    form_password_incorrect:
      'This is not the password of the account. Try again, or press “Forgot password?”.',
    form_code_incorrect: 'This is not the code. Check it, or send a new one.',
    form_password_pwned:
      'This password is in a public list of stolen passwords. Choose another one.',
    form_password_length_too_short: 'Use at least 8 characters.',
    form_username_invalid_length: 'Use 4 to 64 characters.',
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
