'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Bookmark, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { trackEvent } from '@/lib/analytics'
import { plainDescription } from '@/lib/viLabels'

type Suggestion = { id: string; title: string; description: string; cover: string | null }

// Đợt 5C (mẫu C): đầu trang trắng + thanh danh mục tím, rộng hết màn hình.
// Trang dùng header này đặt nó NGOÀI khung max-w của trang.
export const MENU_LINKS = [
  { href: '/', label: 'Trang chủ' },
  { href: '/titles/latest', label: 'Chương mới' },
  { href: '/titles/recommended', label: 'Đề xuất' },
  { href: '/titles/recent', label: 'Truyện mới thêm' },
  { href: '/titles/manga', label: 'Manga' },
  { href: '/titles/manhwa', label: 'Manhwa' },
  { href: '/titles/manhua', label: 'Manhua' },
  { href: '/sources', label: 'Nguồn truyện' },
  { href: '/about', label: 'Giới thiệu' },
]

export default function ReadoraHeaderWithSources({ initialQuery = '', onQueryChange, sticky = false }: { initialQuery?: string; onQueryChange?: (value: string) => void; sticky?: boolean }) {
  const pathname = usePathname()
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
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`))

  return <header className={`${sticky ? 'relative z-30 sm:sticky sm:top-0' : 'relative z-30'} w-full border-b border-[#dfe2ea] bg-white text-[#1f2330]`}>
    <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-2.5 sm:flex-nowrap sm:gap-5 sm:px-8 sm:py-3">
      <Link href="/" aria-label="Readora – trang chủ" className="flex h-10 shrink-0 items-center">
        {/* Logo gốc màu bạc/trắng cho nền tối: đảo màu để đọc được trên nền trắng. */}
        <img src="/upload/logo.png" alt="" className="h-8 w-8 object-contain invert sm:h-9 sm:w-9" />
        <img src="/upload/logo2.png" alt="Readora" className="ml-1.5 h-auto w-[92px] object-contain invert sm:ml-2 sm:w-[112px]" />
      </Link>
      <div className="relative order-3 min-w-0 basis-full sm:order-2 sm:mx-auto sm:max-w-xl sm:flex-1 sm:basis-auto">
        <form role="search" onSubmit={(event) => { event.preventDefault(); search() }} className="flex h-11 min-w-0 items-center rounded-full border border-[#d3d7e2] bg-[#f6f7fa] pl-4 pr-1 focus-within:border-[#4b43c9]">
          <label htmlFor="readora-search" className="sr-only">Tìm kiếm truyện</label>
          <input id="readora-search" value={query} onFocus={() => setSearchFocused(true)} onBlur={() => window.setTimeout(() => setSearchFocused(false), 150)} onChange={(event) => updateQuery(event.target.value)} placeholder="Bạn muốn tìm truyện gì?" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#6b7180]" />
          {query && <button type="button" onClick={() => updateQuery('')} aria-label="Xóa ô tìm kiếm" className="flex h-9 w-9 items-center justify-center rounded-full text-[#6b7180] hover:bg-[#e6e8ef] hover:text-[#1f2330]"><X className="h-4 w-4" /></button>}
          <button type="submit" aria-label="Tìm kiếm" className="ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#4b43c9] text-white hover:bg-[#3b34a8]"><Search className="h-[18px] w-[18px]" /></button>
        </form>
        {searchFocused && (loading || suggestions.length > 0) && <div className="absolute left-0 right-0 top-12 z-40 overflow-hidden rounded-xl border border-[#dfe2ea] bg-white shadow-xl">{loading ? <div className="px-4 py-3 text-sm text-[#4a5060]">Đang tìm...</div> : suggestions.map((item) => <Link key={item.id} href={`/manga/${item.id}`} onClick={() => setSuggestions([])} className="flex gap-3 border-b border-[#eceef3] p-3 last:border-0 hover:bg-[#f6f7fa]"><div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-[#e6e8ef]">{item.cover && <img src={item.cover} alt="" className="h-full w-full object-cover" />}</div><div className="min-w-0"><p className="line-clamp-1 font-semibold text-[#1f2330]">{item.title}</p><p className="mt-1 line-clamp-2 text-xs text-[#4a5060]">{plainDescription(item.description)}</p></div></Link>)}</div>}
      </div>
      <div className="order-2 ml-auto flex shrink-0 gap-2 sm:order-3 sm:ml-0">
        <Link href="/tu-truyen" className="flex h-10 items-center gap-1.5 rounded-lg bg-[#ecebfb] px-3 text-sm font-bold text-[#3b34a8] hover:bg-[#dedcf8]"><Bookmark className="h-4 w-4" />Tủ truyện</Link>
        <Link href="/support" className="flex h-10 items-center rounded-lg border border-[#d3d7e2] px-3 text-sm font-semibold text-[#1f2330] hover:bg-[#f6f7fa]">Ủng hộ</Link>
      </div>
    </div>
    <nav aria-label="Danh mục" className="bg-[#4b43c9]">
      <div className="mx-auto flex w-full max-w-[1440px] gap-0.5 overflow-x-auto whitespace-nowrap px-2 text-sm font-semibold sm:px-6 [scrollbar-width:none]">
        {MENU_LINKS.map((link) => <Link key={link.href} href={link.href} aria-current={isActive(link.href) ? 'page' : undefined} className={`px-3 py-3 text-white ${isActive(link.href) ? 'bg-[#3b34a8]' : 'hover:bg-[#5850d8]'}`}>{link.label}</Link>)}
      </div>
    </nav>
  </header>
}
