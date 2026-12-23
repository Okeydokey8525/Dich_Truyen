'use client'

import { Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import MangaDexHome, { MangaDexHomeShell, type HomePrimary } from '@/components/MangaDexHome'

// Trang đọc (?reader=1) nặng: hook dịch ~3.7k dòng + Lens/Tesseract/ONNX/transformers.
// Nạp động để trang chủ chỉ tải phần cần cho trang chủ.
const ReaderPage = dynamic(() => import('@/components/ReaderPage'), {
  loading: () => <main className="min-h-screen bg-black" />,
})

// Đợt 17: chỉ ô nhỏ này đọc tham số URL. useSearchParams trên trang tĩnh khiến React bỏ HTML vẽ sẵn và vẽ lại
// cả vùng bao quanh; đặt nó trong Suspense riêng thì trang chủ vẽ sẵn được giữ nguyên (hydrate), LCP tính từ HTML.
function ReaderFlag({ onChange }: { onChange: (reader: boolean) => void }) {
  const reader = useSearchParams().get('reader') === '1'
  useEffect(() => { onChange(reader) }, [reader, onChange])
  return null
}

// useSearchParams làm trang tĩnh phải chờ JS mới vẽ phần trong Suspense.
// Đợt 9A: fallback là khung trang chủ (đầu trang + khung chờ, theo màu sáng/tối) thay cho nền đen #151515.
// Máy chủ luôn vẽ trang chủ (có dữ liệu thì vẽ thật, không thì khung chờ); trang đọc (?reader=1) bật sau khi JS chạy.
// Trên link trang đọc, script trong app/page.tsx đã ẩn trang chủ vẽ sẵn nên không thấy nháy.
export default function HomeEntry({ initialPrimary = null }: { initialPrimary?: HomePrimary | null }) {
  const [reader, setReader] = useState(false)
  return (
    <>
      <Suspense fallback={null}><ReaderFlag onChange={setReader} /></Suspense>
      {reader ? <ReaderPage /> : initialPrimary ? <MangaDexHome initialPrimary={initialPrimary} /> : <MangaDexHomeShellOrHome />}
    </>
  )
}

// Không có dữ liệu máy chủ: HTML là khung chờ, trình duyệt tự tải như trước.
const subscribeNothing = () => () => {}
function MangaDexHomeShellOrHome() {
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false)
  return hydrated ? <MangaDexHome /> : <MangaDexHomeShell />
}
