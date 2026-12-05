'use client'

import Link from 'next/link'
import { Search } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'
import { Cover, type MangaCard } from '@/components/MangaDexHome'

function SearchContent() {
  const searchParams = useSearchParams()
  const query = searchParams.get('q')?.trim() || ''
  const page = Math.max(0, Number.parseInt(searchParams.get('page') || '0', 10) || 0)
  const [results, setResults] = useState<MangaCard[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [pageCount, setPageCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    if (!query) {
      setResults([])
      setError('')
      return
    }
    setLoading(true)
    setError('')
    fetch(`/api/mangadex?action=search&q=${encodeURIComponent(query)}&page=${page}`, { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Không tìm được truyện')
        if (!cancelled) {
          setResults(Array.isArray(data.manga) ? data.manga : [])
          setPageCount(typeof data.pageCount === 'number' ? data.pageCount : 0)
        }
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'Không tìm được truyện')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [page, query])

  return (
    <main className="min-h-screen bg-[#151515] text-zinc-100">
      <ReadoraHeader initialQuery={query} />
      <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 pb-20 sm:px-8">
        <section className="mt-8 border-t border-zinc-800 pt-8">
          <div className="flex items-center gap-3"><Search className="h-6 w-6 text-[#8d89d8]" /><h1 className="text-3xl font-bold">Kết quả tìm kiếm</h1></div>
          {query && <p className="mt-2 text-zinc-400">Từ khóa: <span className="text-zinc-200">{query}</span></p>}
          {!query && <p className="mt-8 text-zinc-400">Nhập tên truyện vào thanh tìm kiếm để bắt đầu.</p>}
          {loading && <p className="mt-8 text-zinc-400">Đang tìm...</p>}
          {error && <p className="mt-8 text-red-300">{error}</p>}
          {!loading && !error && query && results.length === 0 && <p className="mt-8 text-zinc-400">Không tìm thấy truyện phù hợp trên MangaDex.</p>}
          <div className="mt-8 grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{results.map((item) => <Link key={item.id} href={`/manga/${item.id}`} className="group min-w-0"><div className="aspect-[3/4] overflow-hidden rounded-lg bg-zinc-800"><Cover item={item} className="transition duration-300 group-hover:scale-105" /></div><h2 className="mt-2 line-clamp-2 text-sm font-semibold text-zinc-200">{item.title}</h2></Link>)}</div>
          {pageCount > 1 && <nav className="mt-10 flex flex-wrap items-center justify-center gap-2" aria-label="Phân trang tìm kiếm"><Link href={`/search?q=${encodeURIComponent(query)}&page=${Math.max(0, page - 1)}`} aria-disabled={page === 0} className={`rounded-lg px-4 py-2 text-sm ${page === 0 ? 'pointer-events-none bg-zinc-800 text-zinc-600' : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'}`}>Trước</Link>{Array.from({ length: Math.min(pageCount, 7) }, (_, index) => { const pageNumber = pageCount <= 7 ? index : Math.min(Math.max(page - 3, 0) + index, pageCount - 1); return <Link key={pageNumber} href={`/search?q=${encodeURIComponent(query)}&page=${pageNumber}`} className={`rounded-lg px-3 py-2 text-sm ${pageNumber === page ? 'bg-[#7773c1] text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`}>{pageNumber + 1}</Link> })}<Link href={`/search?q=${encodeURIComponent(query)}&page=${Math.min(pageCount - 1, page + 1)}`} aria-disabled={page >= pageCount - 1} className={`rounded-lg px-4 py-2 text-sm ${page >= pageCount - 1 ? 'pointer-events-none bg-zinc-800 text-zinc-600' : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'}`}>Sau</Link></nav>}
        </section>
      </div>
    </main>
  )
}

export default function SearchPage() {
  return <Suspense fallback={<main className="min-h-screen bg-[#151515]" />}><SearchContent /></Suspense>
}
