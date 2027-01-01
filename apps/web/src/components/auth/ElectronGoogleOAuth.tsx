import { Button } from '@/components/ui/button'

import { GoogleMark } from './GoogleMark'

/** Shows the browser OAuth alternative below either Electron credential form.
 * @param props - Flow label, loading state, and the caller's OAuth action.
 * @returns Google sign-in controls and browser handoff copy.
 * @example <ElectronGoogleOAuth flow="sign-in" isGoogleLoading={false} disabled={false} onClick={startOAuth} />
 */
export function ElectronGoogleOAuth({
  flow,
  isGoogleLoading,
  disabled,
  onClick,
}: {
  flow: 'sign-in' | 'sign-up'
  isGoogleLoading: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <>
      {/* Divider */}
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-card px-2 text-muted-foreground">
            or continue with
          </span>
        </div>
      </div>

      {/* Google OAuth */}
      <Button
        variant="outline"
        className="flex w-full items-center justify-center gap-2"
        onClick={onClick}
        disabled={disabled}
      >
        {isGoogleLoading ? (
          <div className="h-5 w-5 rounded-full border-2 border-border border-t-muted-foreground motion-safe:animate-spin" />
        ) : (
          <GoogleMark className="h-5 w-5" />
        )}
        <span>
          {isGoogleLoading ? 'Opening browser...' : 'Continue with Google'}
        </span>
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        Google {flow} opens in your browser for security.
      </p>
    </>
  )
}
