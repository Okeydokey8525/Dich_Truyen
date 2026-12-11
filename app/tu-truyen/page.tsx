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
    <main className="min-h-screen bg-page text-ink">
      <ReadoraHeader />
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-20 sm:px-8">
        <section className="pt-8">
          <h1 className="text-3xl font-black sm:text-4xl">Tủ truyện</h1>
          <p className="mt-2 max-w-2xl text-sm text-ink-soft">Lưu trên trình duyệt của máy này, không cần tài khoản. Đổi máy, đổi trình duyệt hoặc xóa dữ liệu trình duyệt thì tủ truyện sẽ trống.</p>
        </section>

        <section id="lich-su" className="mt-10 scroll-mt-32">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-bold">Đang đọc <span className="text-base font-semibold text-muted">({history.length})</span></h2>
            {history.length > 0 && <button type="button" onClick={confirmClear} className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink-soft hover:border-red-400 hover:text-red-700">Xóa lịch sử</button>}
          </div>
          {history.length === 0
            ? <p className="rounded-lg border border-line bg-surface p-5 text-sm text-ink-soft">Chưa đọc truyện nào trên máy này. <Link href="/" className="font-semibold text-accent-fg hover:text-accent-strong-fg">Tìm truyện để đọc</Link></p>
            : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{history.map((entry) => <HistoryCard key={entry.mangaId} entry={entry} removable />)}</div>}
        </section>

        <section id="theo-doi" className="mt-12 scroll-mt-32">
          <h2 className="mb-4 text-2xl font-bold">Đang theo dõi <span className="text-base font-semibold text-muted">({follows.length})</span></h2>
          {follows.length === 0
            ? <p className="rounded-lg border border-line bg-surface p-5 text-sm text-ink-soft">Chưa theo dõi truyện nào. Bấm “Theo dõi” ở trang truyện để thêm vào đây.</p>
            : <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {follows.map((item) => {
                  const reading = library.history[item.mangaId]
                  return (
                    <div key={item.mangaId} className="group min-w-0">
                      <Link href={`/manga/${item.mangaId}`} className="block aspect-[3/4] overflow-hidden rounded-lg bg-line">
                        {item.cover ? <img src={item.cover} alt={item.title} width={256} height={341} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center text-xs text-ink-soft">Chưa có ảnh bìa</div>}
                      </Link>
                      <Link href={`/manga/${item.mangaId}`} className="mt-2 line-clamp-2 text-sm font-bold text-ink hover:text-accent-fg">{item.title}</Link>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-ink-soft">
                        <span className="truncate">{reading ? `Đã đọc tới chương ${reading.chapter}` : 'Chưa đọc'}</span>
                        <button type="button" onClick={() => setFollow(item, false)} aria-label={`Bỏ theo dõi ${item.title}`} title="Bỏ theo dõi" className="shrink-0 rounded p-2 text-accent-fg hover:bg-accent-soft"><BellRing className="h-4 w-4" /></button>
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
