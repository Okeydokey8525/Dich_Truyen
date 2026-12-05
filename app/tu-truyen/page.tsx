'use client'

import Link from 'next/link'
import { BellRing } from 'lucide-react'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'
import { HistoryCard, sortedHistory } from '@/components/ContinueReading'
import { clearHistory, setFollow, useLibrary } from '@/lib/library'

// Đợt 5B: Tủ truyện = truyện đang đọc dở + truyện theo dõi, lưu trên máy này (không cần tài khoản).
export default function LibraryPage() {
  const library = useLibrary()
  const history = sortedHistory(library.history)
  const follows = Object.values(library.follows).sort((a, b) => b.addedAt - a.addedAt)

  const confirmClear = () => {
    if (window.confirm('Xóa toàn bộ lịch sử đọc và đánh dấu "đã đọc" trên máy này? Danh sách theo dõi vẫn giữ.')) clearHistory()
  }

  return (
    <main className="min-h-screen bg-[#151515] text-zinc-100">
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-20 sm:px-8">
        <ReadoraHeader />
        <section className="mt-6 border-t border-zinc-800 pt-8">
          <h1 className="text-3xl font-black sm:text-4xl">Tủ truyện</h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-400">Lưu trên trình duyệt của máy này, không cần tài khoản. Đổi máy, đổi trình duyệt hoặc xóa dữ liệu trình duyệt thì tủ truyện sẽ trống.</p>
        </section>

        <section className="mt-10">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-bold">Đang đọc <span className="text-base font-semibold text-zinc-500">({history.length})</span></h2>
            {history.length > 0 && <button type="button" onClick={confirmClear} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:border-red-400 hover:text-red-300">Xóa lịch sử</button>}
          </div>
          {history.length === 0
            ? <p className="rounded-lg bg-[#1d1d1f] p-5 text-sm text-zinc-400">Chưa đọc truyện nào trên máy này. <Link href="/" className="font-semibold text-[#aaa6ed] hover:text-white">Tìm truyện để đọc</Link></p>
            : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{history.map((entry) => <HistoryCard key={entry.mangaId} entry={entry} removable />)}</div>}
        </section>

        <section className="mt-12">
          <h2 className="mb-4 text-2xl font-bold">Đang theo dõi <span className="text-base font-semibold text-zinc-500">({follows.length})</span></h2>
          {follows.length === 0
            ? <p className="rounded-lg bg-[#1d1d1f] p-5 text-sm text-zinc-400">Chưa theo dõi truyện nào. Bấm “Theo dõi” ở trang truyện để thêm vào đây.</p>
            : <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {follows.map((item) => {
                  const reading = library.history[item.mangaId]
                  return (
                    <div key={item.mangaId} className="group min-w-0">
                      <Link href={`/manga/${item.mangaId}`} className="block aspect-[3/4] overflow-hidden rounded-lg bg-zinc-800">
                        {item.cover ? <img src={item.cover} alt={item.title} width={256} height={341} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center text-xs text-zinc-600">Chưa có ảnh bìa</div>}
                      </Link>
                      <Link href={`/manga/${item.mangaId}`} className="mt-2 line-clamp-2 text-sm font-semibold text-zinc-200">{item.title}</Link>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-zinc-500">
                        <span className="truncate">{reading ? `Đã đọc tới chương ${reading.chapter}` : 'Chưa đọc'}</span>
                        <button type="button" onClick={() => setFollow(item, false)} aria-label={`Bỏ theo dõi ${item.title}`} title="Bỏ theo dõi" className="shrink-0 rounded p-1 text-[#aaa6ed] hover:bg-zinc-800 hover:text-white"><BellRing className="h-4 w-4" /></button>
                      </div>
                    </div>
                  )
                })}
              </div>}
        </section>
      </div>
    </main>
  )
}
