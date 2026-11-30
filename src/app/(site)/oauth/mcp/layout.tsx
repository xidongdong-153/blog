import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

export default function McpOAuthLayout({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-xl">{children}</div>
}
