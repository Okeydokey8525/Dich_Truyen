'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Cover, type MangaCard } from './MangaDexHome'
import ReadoraHeader from './ReadoraHeaderWithSources'

const categoryInfo: Record<string, { title: string; description: string }> = {
  latest: { title: 'Chương mới cập nhật', description: 'Những truyện có chương mới được cập nhật gần đây.' },
  recommended: { title: 'Đề xuất', description: 'Những truyện được MangaDex đề xuất theo mức độ phổ biến.' },
  selfpublished: { title: 'Tự xuất bản', description: 'Những truyện tự xuất bản trên MangaDex.' },
  seasonal: { title: 'Truyện theo mùa', description: 'Những truyện đang được cập nhật trong mùa này.' },
  recent: { title: 'Truyện mới thêm', description: 'Những tựa truyện mới được thêm vào thư viện.' },
  'recently-updated': { title: 'Truyện vừa cập nhật', description: 'Những truyện vừa được cập nhật gần đây.' },
}

export default function MangaDexCategoryPage({ category }: { category: string }) {
  const [items, setItems] = useState<MangaCard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [pageCount, setPageCount] = useState(313)
  const pageSize = 24
  const info = categoryInfo[category] || { title: 'Danh mục truyện', description: '' }

  useEffect(() => {
    setPage(0)
  }, [category])

  useEffect(() => {
    let cancelled = false
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    setLoading(true)
    setError('')
    void fetch(`/api/mangadex?action=category&category=${encodeURIComponent(category)}&page=${page}`, { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Không lấy được danh sách truyện')
        if (cancelled) return
        setItems(Array.isArray(data.manga) ? data.manga : [])
        setPageCount(typeof data.pageCount === 'number' ? data.pageCount : 313)
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'Không lấy được danh sách truyện')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [category, page])

  const visiblePages = Array.from({ length: pageCount }, (_, index) => index)
    .filter((index) => index === 0 || index === pageCount - 1 || Math.abs(index - page) <= 2)

  return (
    <main className="min-h-screen bg-[#151515] text-[#f1f1f1]">
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-20 sm:px-8">
        <ReadoraHeader sticky />

        <div className="mt-10 flex items-end justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-[0.25em] text-zinc-500">Thư viện Readora</p>
            <h1 className="mt-2 text-4xl font-black text-zinc-100 sm:text-5xl">{info.title}</h1>
            <p className="mt-3 max-w-2xl text-zinc-400">{info.description}</p>
          </div>
          <Link href="/" className="hidden items-center gap-2 text-sm font-semibold text-zinc-300 hover:text-white sm:flex">
            <ArrowLeft className="h-4 w-4" /> Trang chủ
          </Link>
        </div>

        {loading && <div className="py-24 text-center text-zinc-500">Đang tải danh sách truyện...</div>}
        {error && <div className="mt-8 border-l-4 border-red-500 bg-red-950/30 p-4 text-red-200">{error}</div>}
        {!loading && !error && (
          <div className="mt-10 grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {items.map((item) => (
              <Link key={item.id} href={`/manga/${item.id}`} className="group">
                <div className="aspect-[3/4] overflow-hidden rounded-lg bg-zinc-800">
                  <Cover item={item} className="transition duration-300 group-hover:scale-105" />
                </div>
                <h2 className="mt-2 line-clamp-2 text-sm font-semibold text-zinc-200 group-hover:text-white">{item.title}</h2>
                <p className="mt-1 text-xs text-zinc-500">{item.year || 'Manga'}{item.tags[0] ? ` · ${item.tags[0]}` : ''}</p>
              </Link>
            ))}
          </div>
        )}

        {!loading && !error && items.length === 0 && <p className="py-24 text-center text-zinc-500">Chưa có truyện trong danh mục này.</p>}

        {!loading && !error && items.length > 0 && (
          <nav className="mt-12 flex flex-wrap items-center justify-center gap-2" aria-label="Phân trang danh sách truyện">
            <button type="button" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm font-semibold text-zinc-200 enabled:hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40">Trang trước</button>
            {visiblePages.map((pageIndex, index) => (
              <span key={pageIndex} className="contents">
                {index > 0 && visiblePages[index - 1] !== pageIndex - 1 && <span className="px-1 text-zinc-600">…</span>}
                <button type="button" onClick={() => setPage(pageIndex)} className={`h-9 min-w-9 rounded-lg px-2 text-sm font-semibold ${pageIndex === page ? 'bg-[#7773c1] text-white' : 'border border-zinc-700 text-zinc-300 hover:bg-zinc-800'}`}>{pageIndex + 1}</button>
              </span>
            ))}
            <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm font-semibold text-zinc-200 enabled:hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40">Trang sau</button>
            <span className="ml-2 text-xs text-zinc-500">Trang {page + 1}/{pageCount}</span>
          </nav>
        )}
      </div>
    </main>
  )
}
