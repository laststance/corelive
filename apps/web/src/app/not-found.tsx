import type { Metadata } from 'next'

import { WrongAddress } from '@/components/WrongAddress'

export const metadata: Metadata = { title: 'Page not found' }

/**
 * Answers an address that no page has, such as an old bookmark or a typing mistake.
 * Next.js renders it for every unknown address, for people who are signed in and for those who are not.
 * @example
 * // https://www.corelive.app/skil-tree
 */
export default function NotFound() {
  return <WrongAddress />
}
