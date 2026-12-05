'use client'

import Link from 'next/link'
import { ArrowRight, X } from 'lucide-react'
import { removeHistory, resumeHref, useLibrary, type HistoryEntry } from '@/lib/library'
import { timeAgo } from '@/lib/viLabels'

// Đợt 5B: thẻ "đọc tiếp" (truyện đang đọc dở, lưu trên máy). Dùng ở trang chủ và trang Tủ truyện.

export const sortedHistory = (history: Record<string, HistoryEntry>) =>
  Object.values(history).sort((a, b) => b.updatedAt - a.updatedAt)

export function HistoryCard({ entry, removable = false }: { entry: HistoryEntry; removable?: boolean }) {
  const progress = entry.pageCount > 0 ? Math.min(100, Math.round((entry.page / entry.pageCount) * 100)) : 0
  return (
    <div className="group relative flex gap-3 rounded-xl border border-[#dfe2ea] bg-white p-2.5 transition hover:border-[#c9c6f7]">
      <Link href={resumeHref(entry)} className="h-[76px] w-[54px] shrink-0 overflow-hidden rounded-md bg-[#dfe2ea]">
        {entry.cover ? <img src={entry.cover} alt="" width={60} height={84} loading="lazy" className="h-full w-full object-cover" /> : null}
      </Link>
      <Link href={resumeHref(entry)} className="min-w-0 flex-1 pr-5">
        <p className="line-clamp-1 font-bold text-[#1f2330]">{entry.title}</p>
        <p className="mt-0.5 line-clamp-1 text-sm text-[#4a5060]">Chương {entry.chapter}{entry.chapterTitle ? ` – ${entry.chapterTitle}` : ''}</p>
        <p className="mt-0.5 text-xs text-[#5b6170]">Trang {entry.page}/{entry.pageCount} · {timeAgo(entry.updatedAt)}</p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#e6e8ef]" aria-hidden><div className="h-full rounded-full bg-[#4b43c9]" style={{ width: `${progress}%` }} /></div>
      </Link>
      {removable && (
        <button type="button" onClick={() => removeHistory(entry.mangaId)} aria-label={`Xóa ${entry.title} khỏi lịch sử`} title="Xóa khỏi lịch sử" className="absolute right-1.5 top-1.5 rounded p-1.5 text-[#5b6170] hover:bg-[#eef0f4] hover:text-[#1f2330]">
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
    <section className="mb-2">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-extrabold text-[#1f2330] sm:text-2xl">Đọc tiếp</h2>
        <Link href="/tu-truyen" className="flex items-center gap-1 text-sm font-semibold text-[#4b43c9] hover:text-[#3b34a8]">Tủ truyện <ArrowRight className="h-4 w-4" /></Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {entries.map((entry) => <HistoryCard key={entry.mangaId} entry={entry} />)}
      </div>
    </section>
  )
}
