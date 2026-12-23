import type { Metadata } from 'next'
import type { ReactNode } from 'react'

// Đợt 15: trang này là client component nên metadata đặt ở layout.
export const metadata: Metadata = { title: 'Ủng hộ Readora', description: 'Ủng hộ chi phí máy chủ để Readora tiếp tục dịch truyện miễn phí.' }

export default function Layout({ children }: { children: ReactNode }) {
  return children
}
