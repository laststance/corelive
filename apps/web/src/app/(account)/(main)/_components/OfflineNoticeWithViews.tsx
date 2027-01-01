'use client'

import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'

import { OfflineNotice } from '@/components/OfflineNotice'

/** Reads the view from the address. It is apart, because only this part has to wait for the address.
 * @example <NoticeOfView />
 */
function NoticeOfView() {
  return <OfflineNotice view={String(useSearchParams())} />
}

/**
 * The {@link OfflineNotice} of the signed-in pages, where a link can also lead to another view of the open page: a
 * category of the Dashboard, or "Dashboard" itself while one is chosen. Without a connection such a press waits like
 * any other, so it is named and can be given up. The layout of these pages renders it.
 * @example <OfflineNoticeWithViews />
 */
export function OfflineNoticeWithViews() {
  return (
    <Suspense>
      <NoticeOfView />
    </Suspense>
  )
}
