'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Bookmark, ChevronDown, Heart, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { trackEvent } from '@/lib/analytics'
import { GENRE_GROUPS, GENRES, RANKINGS } from '@/lib/genres'
import { plainDescription } from '@/lib/viLabels'
import ThemeToggle from './ThemeToggle'

type Suggestion = { id: string; title: string; description: string; cover: string | null }

// Đợt 5C (mẫu C): đầu trang trắng + thanh danh mục tím, rộng hết màn hình.
// Trang dùng header này đặt nó NGOÀI khung max-w của trang.
// Đợt 6B: thêm "Thể loại ▾", "Xếp hạng ▾" (mở bảng ngay dưới thanh tím), Lịch sử, Theo dõi.
// "Đề xuất" và "Truyện mới thêm" chuyển vào Xếp hạng.
type MenuId = 'genre' | 'rank'
export const MENU_LINKS: Array<{ href: string; label: string } | { menu: MenuId; label: string }> = [
  { href: '/', label: 'Trang chủ' },
  { menu: 'genre', label: 'Thể loại' },
  { menu: 'rank', label: 'Xếp hạng' },
  { href: '/titles/latest', label: 'Chương mới' },
  { href: '/titles/manga', label: 'Manga' },
  { href: '/titles/manhwa', label: 'Manhwa' },
  { href: '/titles/manhua', label: 'Manhua' },
  { href: '/tu-truyen#lich-su', label: 'Lịch sử' },
  { href: '/tu-truyen#theo-doi', label: 'Theo dõi' },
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
  const isActive = (href: string) => {
    const path = href.split('#')[0]
    if (href.includes('#')) return false
    return path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`)
  }
  const isMenuActive = (menu: MenuId) => menu === 'genre'
    ? pathname.startsWith('/the-loai/')
    : RANKINGS.some((item) => pathname === item.href)

  // Đóng bảng thả xuống khi bấm ra ngoài, bấm Esc hoặc chuyển trang.
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null)
  const navRef = useRef<HTMLElement>(null)
  const [menuPath, setMenuPath] = useState(pathname)
  if (menuPath !== pathname) { setMenuPath(pathname); setOpenMenu(null) }
  useEffect(() => {
    if (!openMenu) return
    // Đợt 9A: cú bấm ra ngoài chỉ đóng bảng, không mở luôn thẻ truyện nằm bên dưới.
    let swallowClick = false
    const onPointer = (event: PointerEvent) => {
      if (navRef.current?.contains(event.target as Node)) return
      swallowClick = true
      setOpenMenu(null)
    }
    const onClick = (event: MouseEvent) => {
      if (!swallowClick) return
      swallowClick = false
      event.preventDefault()
      event.stopPropagation()
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenMenu(null) }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      // Bảng đóng ngay lúc nhấn chuột, click đến sau khi nhả: giữ bộ chặn tới khi click đó tới (tối đa 1 giây).
      if (swallowClick) window.setTimeout(() => document.removeEventListener('click', onClick, true), 1000)
      else document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [openMenu])

  return <header className={`${sticky ? 'relative z-30 sm:sticky sm:top-0' : 'relative z-30'} w-full border-b border-line bg-surface text-ink`}>
    <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center gap-x-2 gap-y-2.5 px-4 py-2.5 sm:flex-nowrap sm:gap-5 sm:px-8 sm:py-3">
      <Link href="/" aria-label="Readora – trang chủ" className="flex h-10 shrink-0 items-center">
        {/* Logo gốc màu bạc/trắng cho nền tối: đảo màu ở chế độ sáng, giữ nguyên ở chế độ tối. */}
        <img src="/upload/logo.png" alt="" className="h-8 w-8 object-contain invert sm:h-9 sm:w-9 dark:invert-0" />
        <img src="/upload/logo2.png" alt="Readora" className="ml-1.5 h-auto w-[80px] object-contain min-[400px]:w-[92px] invert sm:ml-2 sm:w-[112px] dark:invert-0" />
      </Link>
      <div className="relative order-3 min-w-0 basis-full sm:order-2 sm:mx-auto sm:max-w-xl sm:flex-1 sm:basis-auto">
        <form role="search" onSubmit={(event) => { event.preventDefault(); search() }} className="flex h-11 min-w-0 items-center rounded-full border border-line-strong bg-surface-2 pl-4 pr-1 focus-within:border-accent">
          <label htmlFor="readora-search" className="sr-only">Tìm kiếm truyện</label>
          <input id="readora-search" value={query} onFocus={() => setSearchFocused(true)} onBlur={() => window.setTimeout(() => setSearchFocused(false), 150)} onChange={(event) => updateQuery(event.target.value)} placeholder="Bạn muốn tìm truyện gì?" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-2" />
          {query && <button type="button" onClick={() => updateQuery('')} aria-label="Xóa ô tìm kiếm" className="flex h-9 w-9 items-center justify-center rounded-full text-muted-2 hover:bg-chip hover:text-ink"><X className="h-4 w-4" /></button>}
          <button type="submit" aria-label="Tìm kiếm" className="ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white hover:bg-accent-strong"><Search className="h-[18px] w-[18px]" /></button>
        </form>
        {searchFocused && (loading || suggestions.length > 0) && <div className="absolute left-0 right-0 top-12 z-40 overflow-hidden rounded-xl border border-line bg-surface shadow-xl">{loading ? <div className="px-4 py-3 text-sm text-ink-soft">Đang tìm...</div> : suggestions.map((item) => <Link key={item.id} href={`/manga/${item.id}`} onClick={() => setSuggestions([])} className="flex gap-3 border-b border-line-soft p-3 last:border-0 hover:bg-surface-2"><div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-chip">{item.cover && <img src={item.cover} alt="" className="h-full w-full object-cover" />}</div><div className="min-w-0"><p className="line-clamp-1 font-semibold text-ink">{item.title}</p><p className="mt-1 line-clamp-2 text-xs text-ink-soft">{plainDescription(item.description)}</p></div></Link>)}</div>}
      </div>
      {/* Điện thoại: nút Ủng hộ chỉ còn biểu tượng để logo + 3 nút vẫn nằm trên một hàng. */}
      <div className="order-2 ml-auto flex shrink-0 gap-1.5 sm:order-3 sm:ml-0 sm:gap-2">
        <ThemeToggle />
        <Link href="/tu-truyen" className="flex h-10 items-center gap-1.5 rounded-lg bg-accent-soft px-3 text-sm font-bold text-accent-strong-fg hover:bg-accent-soft-2"><Bookmark className="h-4 w-4" />Tủ truyện</Link>
        <Link href="/support" aria-label="Ủng hộ" className="flex h-10 w-10 items-center justify-center rounded-lg border border-line-strong text-sm font-semibold text-ink hover:bg-surface-2 sm:w-auto sm:px-3"><Heart className="h-[18px] w-[18px] sm:hidden" aria-hidden /><span className="hidden sm:inline">Ủng hộ</span></Link>
      </div>
    </div>
    <nav ref={navRef} aria-label="Danh mục" className="relative bg-accent">
      <div className="mx-auto flex w-full max-w-[1440px] gap-0.5 overflow-x-auto whitespace-nowrap px-2 text-sm font-semibold sm:px-6 [scrollbar-width:none]">
        {MENU_LINKS.map((link) => 'menu' in link
          ? <button key={link.menu} type="button" aria-expanded={openMenu === link.menu} aria-controls={`menu-${link.menu}`} onClick={() => setOpenMenu((current) => (current === link.menu ? null : link.menu))}
              className={`flex items-center gap-1 px-3 py-3 text-white ${openMenu === link.menu || isMenuActive(link.menu) ? 'bg-accent-strong' : 'hover:bg-[#5850d8]'}`}>
              {link.label}<ChevronDown className={`h-4 w-4 transition ${openMenu === link.menu ? 'rotate-180' : ''}`} aria-hidden />
            </button>
          : <Link key={link.href} href={link.href} aria-current={isActive(link.href) ? 'page' : undefined} className={`px-3 py-3 text-white ${isActive(link.href) ? 'bg-accent-strong' : 'hover:bg-[#5850d8]'}`}>{link.label}</Link>)}
      </div>
      {/* Bảng thả xuống nằm ngoài dải cuộn ngang để không bị cắt trên điện thoại. */}
      {openMenu && <div id={`menu-${openMenu}`} className="absolute inset-x-0 top-full z-40 border-b border-line bg-surface text-ink shadow-xl">
        <div className="mx-auto max-h-[70vh] w-full max-w-[1440px] overflow-y-auto px-4 py-4 sm:px-8">
          {openMenu === 'genre' && <Link href="/search?sort=popular" onClick={() => setOpenMenu(null)} className="mb-3 inline-flex items-center gap-1.5 rounded-lg bg-accent-soft px-3 py-2 text-sm font-bold text-accent-strong-fg hover:bg-accent-soft-2"><Search className="h-4 w-4" aria-hidden />Tìm nâng cao: chọn nhiều thể loại, tình trạng, nước</Link>}
          {openMenu === 'genre' ? GENRE_GROUPS.map((group) => (
            <div key={group.id} className="mb-4 last:mb-0">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-2">{group.label}</p>
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-6">
                {GENRES.filter((genre) => genre.group === group.id).map((genre) => <Link key={genre.slug} href={`/the-loai/${genre.slug}`} onClick={() => setOpenMenu(null)} aria-current={pathname === `/the-loai/${genre.slug}` ? 'page' : undefined} className="truncate rounded-md px-2 py-1.5 text-sm hover:bg-surface-2 hover:text-accent-fg aria-[current=page]:font-bold aria-[current=page]:text-accent-fg">{genre.name}</Link>)}
              </div>
            </div>
          )) : <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-6">
            {RANKINGS.map((item) => <Link key={item.href} href={item.href} onClick={() => setOpenMenu(null)} aria-current={pathname === item.href ? 'page' : undefined} className="rounded-md px-2 py-2 text-sm font-semibold hover:bg-surface-2 hover:text-accent-fg aria-[current=page]:text-accent-fg">{item.label}</Link>)}
          </div>}
        </div>
      </div>}
    </nav>
  </header>
}
