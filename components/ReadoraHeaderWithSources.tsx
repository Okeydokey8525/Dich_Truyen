'use client'

import Link from 'next/link'
import { ArrowRight, RefreshCw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { trackEvent } from '@/lib/analytics'
import { plainDescription } from '@/lib/viLabels'

type Suggestion = { id: string; title: string; description: string; cover: string | null }

export default function ReadoraHeaderWithSources({ initialQuery = '', onQueryChange, sticky = false }: { initialQuery?: string; onQueryChange?: (value: string) => void; sticky?: boolean }) {
  const [query, setQuery] = useState(initialQuery)
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [searchFocused, setSearchFocused] = useState(false)

  useEffect(() => setQuery(initialQuery), [initialQuery])
  useEffect(() => {
    const normalized = query.trim()
    if (normalized.length < 2) { setSuggestions([]); return }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const response = await fetch(`/api/rawkuma?action=search&q=${encodeURIComponent(normalized)}`)
        const data = await response.json()
        if (!cancelled) setSuggestions(Array.isArray(data.results) ? data.results : [])
      } catch { if (!cancelled) setSuggestions([]) } finally { if (!cancelled) setLoading(false) }
    }, query.endsWith(' ') ? 0 : 1500)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [query])

  const updateQuery = (value: string) => { setQuery(value); onQueryChange?.(value) }
  const search = () => { if (!query.trim()) return; trackEvent('search_submit'); window.location.href = `/search?q=${encodeURIComponent(query.trim())}` }

  return <header className={`${sticky ? 'sticky top-0 z-20 backdrop-blur' : ''} py-3 sm:py-4`}>
    {/* Đợt 5A: bỏ email ở đầu trang (chân trang vẫn có). Điện thoại: logo + menu một hàng, ô tìm kiếm rộng hết hàng dưới. */}
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-3 sm:flex-nowrap sm:gap-4">
      <Link href="/" aria-label="Readora" className="flex h-10 w-[128px] shrink-0 items-center sm:h-11 sm:w-[178px]"><img src="/upload/logo.png" alt="Readora" className="h-8 w-8 object-contain sm:h-10 sm:w-10" /><img src="/upload/logo2.png" alt="" className="ml-1.5 h-auto w-[88px] object-contain sm:ml-2 sm:w-[122px]" /></Link>
      <nav className="ml-auto flex gap-0.5 text-[13px] font-semibold whitespace-nowrap sm:hidden"><Link href="/tu-truyen" className="rounded-md px-1.5 py-1.5 text-zinc-200 hover:bg-zinc-800 hover:text-white">Tủ truyện</Link><Link href="/about" className="rounded-md px-1.5 py-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white hidden min-[380px]:inline">Giới thiệu</Link><Link href="/sources" className="rounded-md px-1.5 py-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white hidden min-[440px]:inline">Nguồn</Link><Link href="/support" className="rounded-md px-1.5 py-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">Ủng hộ</Link></nav>
      <div className="relative min-w-0 basis-full sm:basis-auto sm:flex-1"><form onSubmit={(event) => { event.preventDefault(); search() }} className="flex h-11 min-w-0 items-center rounded-xl bg-[#292929] px-3"><Search className="h-5 w-5 text-zinc-500" /><input value={query} onFocus={() => setSearchFocused(true)} onBlur={() => window.setTimeout(() => setSearchFocused(false), 150)} onChange={(event) => updateQuery(event.target.value)} placeholder="Tìm kiếm truyện" className="min-w-0 flex-1 bg-transparent px-3 outline-none placeholder:text-zinc-500" /><button type="button" onClick={() => updateQuery('')} aria-label="Xóa tìm kiếm" className="p-2 text-zinc-500 hover:text-white"><RefreshCw className="h-5 w-5" /></button><button type="submit" aria-label="Tìm kiếm" className="p-2 text-zinc-400 hover:text-white"><ArrowRight className="h-5 w-5" /></button></form>{searchFocused && (loading || suggestions.length > 0) && <div className="absolute left-0 right-0 top-12 z-40 overflow-hidden rounded-xl border border-zinc-700 bg-[#202020] shadow-2xl">{loading ? <div className="px-4 py-3 text-sm text-zinc-500">Đang tìm...</div> : suggestions.map((item) => <Link key={item.id} href={`/manga/${item.id}`} onClick={() => setSuggestions([])} className="flex gap-3 border-b border-zinc-700/70 p-3 last:border-0 hover:bg-zinc-800"><div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-zinc-800">{item.cover && <img src={item.cover} alt="" className="h-full w-full object-cover" />}</div><div className="min-w-0"><p className="line-clamp-1 font-semibold text-zinc-100">{item.title}</p><p className="mt-1 line-clamp-2 text-xs text-zinc-500">{plainDescription(item.description)}</p></div></Link>)}</div>}</div>
    </div>
    <nav className="mt-4 hidden gap-1 overflow-x-auto pb-3 text-sm font-semibold whitespace-nowrap sm:flex"><Link href="/tu-truyen" className="rounded-md px-2 py-1.5 text-zinc-200 hover:bg-zinc-800 hover:text-white">Tủ truyện</Link><Link href="/about" className="rounded-md px-2 py-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">Giới thiệu</Link><Link href="/sources" className="rounded-md px-2 py-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">Nguồn</Link><Link href="/support" className="rounded-md px-2 py-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">Ủng hộ</Link></nav>
  </header>
}
