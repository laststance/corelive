'use client'

import { useSyncExternalStore } from 'react'

import { openStorage } from '@/lib/openStorage'

/** Stands in this browser while somebody wants the categories of the sidebar on EXP+ too. */
const STORAGE_KEY = 'corelive-exp-sidebar-categories'

const listeners = new Set<() => void>()

/** Hears when the choice changes here or in another tab. */
function subscribe(onChange: () => void): () => void {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return (): void => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

/**
 * Keeps whether the categories of the sidebar are open on EXP+, where the page shows the same names and totals.
 *
 * {@link Category} uses it there. On every other page the list is always open.
 * @returns Whether they are open, and a way to change it. They are folded until somebody opens them.
 * @example const [isUnfolded, setUnfolded] = useUnfoldedOnExp()
 */
export function useUnfoldedOnExp(): [boolean, (isOpen: boolean) => void] {
  const isOpen = useSyncExternalStore(
    subscribe,
    () => openStorage()?.getItem(STORAGE_KEY) === 'open',
    () => false,
  )
  return [
    isOpen,
    (next): void => {
      if (next) openStorage()?.setItem(STORAGE_KEY, 'open')
      else openStorage()?.removeItem(STORAGE_KEY)
      for (const listener of listeners) listener()
    },
  ]
}
