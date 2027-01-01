import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { keepTitle } from '@/lib/keepTitle'

/**
 * Names the browser tab after the step that stands there, because people look for the tab again after the mail.
 * {@link AuthStep}, {@link AuthNotice} and {@link AuthLoading} call it with their heading.
 * @param title - The heading of the step, or null where the tab keeps the name of the page.
 * @example useTabTitle('Check your email')
 */
export function useTabTitle(title: string | null): void {
  useCycleEffect(
    () => (title === null ? undefined : keepTitle(`${title} | CoreLive`)),
    [title],
  )
}
