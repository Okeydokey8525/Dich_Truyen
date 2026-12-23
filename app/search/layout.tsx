import type { Metadata } from 'next'
import type { ReactNode } from 'react'

// Đợt 15: trang này là client component nên metadata đặt ở layout.
export const metadata: Metadata = { title: 'Tìm truyện', description: 'Tìm manga, manhwa, manhua theo tên (gõ tiếng Việt được), thể loại, tình trạng và nước.', alternates: { canonical: '/search' } }

export default function Layout({ children }: { children: ReactNode }) {
  return children
}
