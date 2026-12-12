'use client'

import { Suspense } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import MangaDexHome, { MangaDexHomeShell } from '@/components/MangaDexHome'

// Trang đọc (?reader=1) nặng: hook dịch ~3.7k dòng + Lens/Tesseract/ONNX/transformers.
// Nạp động để trang chủ chỉ tải phần cần cho trang chủ.
const ReaderPage = dynamic(() => import('@/components/ReaderPage'), {
  loading: () => <main className="min-h-screen bg-black" />,
})

function HomePageContent() {
  const searchParams = useSearchParams()
  if (searchParams.get('reader') === '1') return <ReaderPage />
  return <MangaDexHome />
}

// useSearchParams làm trang tĩnh phải chờ JS mới vẽ phần trong Suspense.
// Đợt 9A: fallback là khung trang chủ (đầu trang + khung chờ, theo màu sáng/tối) thay cho nền đen #151515.
export default function HomeEntry() {
  return (
    <Suspense fallback={<MangaDexHomeShell />}>
      <HomePageContent />
    </Suspense>
  )
}
