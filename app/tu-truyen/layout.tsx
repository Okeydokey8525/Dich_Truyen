import type { Metadata } from 'next'
import type { ReactNode } from 'react'

// Đợt 15: trang này là client component nên metadata đặt ở layout.
export const metadata: Metadata = { title: 'Tủ truyện', description: 'Lịch sử đọc và truyện đang theo dõi, lưu trên máy của bạn.', robots: { index: false, follow: false } }

export default function Layout({ children }: { children: ReactNode }) {
  return children
}
