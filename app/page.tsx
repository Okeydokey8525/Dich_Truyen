'use client'

import { Suspense } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import MangaDexHome from '@/components/MangaDexHome'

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

export default function HomePage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#151515]" />}>
      <HomePageContent />
    </Suspense>
  )
}
