'use client'

import Link from 'next/link'
import { ArrowRight, X } from 'lucide-react'
import { removeHistory, resumeHref, useLibrary, type HistoryEntry } from '@/lib/library'

// Đợt 5B: thẻ "đọc tiếp" (truyện đang đọc dở, lưu trên máy). Dùng ở trang chủ và trang Tủ truyện.

const timeAgo = (time: number) => {
  const minutes = Math.round((Date.now() - time) / 60000)
  if (minutes < 1) return 'vừa xong'
  if (minutes < 60) return `${minutes} phút trước`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} giờ trước`
  const days = Math.round(hours / 24)
  return days < 30 ? `${days} ngày trước` : new Date(time).toLocaleDateString('vi-VN')
}

export const sortedHistory = (history: Record<string, HistoryEntry>) =>
  Object.values(history).sort((a, b) => b.updatedAt - a.updatedAt)

export function HistoryCard({ entry, removable = false }: { entry: HistoryEntry; removable?: boolean }) {
  const progress = entry.pageCount > 0 ? Math.min(100, Math.round((entry.page / entry.pageCount) * 100)) : 0
  return (
    <div className="group relative flex gap-3 rounded-lg bg-[#232323] p-3 transition hover:bg-[#2b2b2b]">
      <Link href={resumeHref(entry)} className="h-[84px] w-[60px] shrink-0 overflow-hidden rounded bg-zinc-800">
        {entry.cover ? <img src={entry.cover} alt="" width={60} height={84} loading="lazy" className="h-full w-full object-cover" /> : null}
      </Link>
      <Link href={resumeHref(entry)} className="min-w-0 flex-1 pr-5">
        <p className="line-clamp-1 font-bold text-zinc-100">{entry.title}</p>
        <p className="mt-1 line-clamp-1 text-sm text-zinc-300">Chương {entry.chapter}{entry.chapterTitle ? ` – ${entry.chapterTitle}` : ''}</p>
        <p className="mt-1 text-xs text-zinc-500">Trang {entry.page}/{entry.pageCount} · {timeAgo(entry.updatedAt)}</p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-zinc-700" aria-hidden><div className="h-full rounded-full bg-[#8d89d8]" style={{ width: `${progress}%` }} /></div>
      </Link>
      {removable && (
        <button type="button" onClick={() => removeHistory(entry.mangaId)} aria-label={`Xóa ${entry.title} khỏi lịch sử`} title="Xóa khỏi lịch sử" className="absolute right-2 top-2 rounded p-1 text-zinc-500 hover:bg-zinc-700 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}

// Mục "Đọc tiếp" ở trang chủ: chỉ hiện khi máy này đã từng đọc truyện.
export default function ContinueReading({ limit = 4 }: { limit?: number }) {
  const library = useLibrary()
  const entries = sortedHistory(library.history).slice(0, limit)
  if (entries.length === 0) return null
  return (
    <section className="mt-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold text-zinc-100 sm:text-2xl">Đọc tiếp</h2>
        <Link href="/tu-truyen" className="flex items-center gap-1 text-sm font-semibold text-zinc-400 hover:text-white">Tủ truyện <ArrowRight className="h-4 w-4" /></Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {entries.map((entry) => <HistoryCard key={entry.mangaId} entry={entry} />)}
      </div>
    </section>
  )
}
