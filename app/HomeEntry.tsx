'use client'

import { Suspense } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import MangaDexHome, { MangaDexHomeShell, type HomePrimary } from '@/components/MangaDexHome'

// Trang đọc (?reader=1) nặng: hook dịch ~3.7k dòng + Lens/Tesseract/ONNX/transformers.
// Nạp động để trang chủ chỉ tải phần cần cho trang chủ.
const ReaderPage = dynamic(() => import('@/components/ReaderPage'), {
  loading: () => <main className="min-h-screen bg-black" />,
})

function HomePageContent({ initialPrimary }: { initialPrimary: HomePrimary | null }) {
  const searchParams = useSearchParams()
  if (searchParams.get('reader') === '1') return <ReaderPage />
  return <MangaDexHome initialPrimary={initialPrimary} />
}

// useSearchParams làm trang tĩnh phải chờ JS mới vẽ phần trong Suspense.
// Đợt 9A: fallback là khung trang chủ (đầu trang + khung chờ, theo màu sáng/tối) thay cho nền đen #151515.
// Đợt 17: có dữ liệu từ máy chủ thì fallback là trang chủ thật (HTML tĩnh đã có khung nổi bật và lưới truyện);
// React bỏ HTML này và vẽ lại khi JS chạy, nên không lo lệch hydration.
export default function HomeEntry({ initialPrimary = null }: { initialPrimary?: HomePrimary | null }) {
  return (
    <Suspense fallback={initialPrimary ? <MangaDexHome initialPrimary={initialPrimary} /> : <MangaDexHomeShell />}>
      <HomePageContent initialPrimary={initialPrimary} />
    </Suspense>
  )
}
